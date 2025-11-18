/**
 * Welcome to Cloudflare Workers! This is your first worker.
 *
 * - Run "npm run dev" in your terminal to start a development server
 * - Open a browser tab at http://localhost:8787/ to see your worker in action
 * - Run "npm run deploy" to publish your worker
 *
 * Learn more at https://developers.cloudflare.com/workers/
 */

export default {
	async fetch(request, env, ctx) {
		console.info({ message: 'Hello World Worker received a request!' })
		return new Response('Hello World!')
	},

	async scheduled(event, env, ctx) {
		switch (event.cron) {
			case '27 0/1 * * *':
				const [counterRes, lastUpdateIdRes, updatesRes] = await Promise.all([
					redisFetch('get/counter'),
					redisFetch('get/last_update_id'),
					fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/getUpdates`)
				])
				const { result: counterResult } = await counterRes.json()
				let next = Number(counterResult) || 0
				const { result: lastUpdateId } = await lastUpdateIdRes.json()
				const updates = await updatesRes.json()

				const filtered = updates.result.filter(update => update.channel_post?.entities?.some(e => e.url.includes('spotify.com/track')))
				const me = filtered.at(-1)

				if (me && Number(lastUpdateId) !== me.update_id) {
					await redisFetch('set/last_update_id', 'POST', me.update_id.toString())
					let counter2 = Number(me.channel_post.text) || 0
					if (counter2 > next) next = counter2
				}

				const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
					method: 'POST',
					headers: {
						'Content-Type': 'application/x-www-form-urlencoded',
						'Authorization': 'Basic ' + toBase64(process.env.CLIENT_ID + ':' + process.env.CLIENT_SECRET)
					},
					body: new URLSearchParams({
						'grant_type': 'client_credentials'
					})
				})
				const { access_token } = await tokenRes.json()

				const playlistRes = await fetch(`https://api.spotify.com/v1/playlists/${process.env.PLAYLIST_ID}`, {
					headers: {
						'Authorization': 'Bearer ' + access_token
					}
				})
				const { tracks: { items } } = await playlistRes.json()

				if (items[next]) {
					await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendMessage`, {
						method: 'POST',
						headers: {
							'Content-Type': 'application/json'
						},
						body: JSON.stringify({
							chat_id: '-1002927122841',
							text: `[||${next + 1}||](https://open.spotify.com/track/${items[next].track.id}?si=schizofy)`,
							parse_mode: 'MarkdownV2',
							link_preview_options: {
								is_disabled: false,
								url: `https://open.spotify.com/track/${items[next].track.id}?si=schizofy`,
								prefer_large_media: true,
							}
						})
					})

					await redisFetch('set/counter', 'POST', (next + 1).toString())
				}

				break
		}
		console.log('cron processed')
	},
}

function toBase64(str) {
	return btoa(unescape(encodeURIComponent(str)))
}

async function redisFetch(path, method = 'GET', body) {
	const options = {
		method,
		headers: {
			'Authorization': `Bearer ${process.env.REDIS_SECRET}`
		}
	}
	if (body !== undefined) {
		options.headers['Content-Type'] = 'application/json'
		options.body = body
	}
	return fetch(`${process.env.REDIS_URL}/${path}`, options)
}