const express = require('express');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;
const CLIENT_ID = process.env.CLIENT_ID;       // from Twitch dev
const CLIENT_SECRET = process.env.CLIENT_SECRET;

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error('Missing CLIENT_ID or CLIENT_SECRET in environment variables.');
  process.exit(1);
}

// simple in-memory cache for app access token
let appAccess = {
  token: null,
  expiresAt: 0
};

async function getAppAccessToken() {
  const now = Date.now();
  if (appAccess.token && appAccess.expiresAt > now + 5000) {
    return appAccess.token;
  }
  const url = `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(CLIENT_ID)}&client_secret=${encodeURIComponent(CLIENT_SECRET)}&grant_type=client_credentials`;
  try {
    const resp = await axios.post(url);
    const data = resp.data;
    // data: { access_token, expires_in, token_type }
    appAccess.token = data.access_token;
    appAccess.expiresAt = now + (data.expires_in * 1000);
    return appAccess.token;
  } catch (err) {
    console.error('Failed to get app access token:', err?.response?.data || err.message);
    throw new Error('Failed to get app access token');
  }
}

app.get('/player.m3u8', async (req, res) => {
  const id = (req.query.id || '').trim();
  if (!id) {
    return res.status(400).send('Missing id parameter. Usage: /player.m3u8?id=<twitch_channel>');
  }

  try {
    // 1) get app token
    const appToken = await getAppAccessToken();

    // 2) get channel access token (token + sig)
    // Use Twitch's legacy access_token endpoint which still works for many cases
    const accessTokenUrl = `https://api.twitch.tv/api/channels/${encodeURIComponent(id)}/access_token`;
    const r = await axios.get(accessTokenUrl, {
      headers: {
        'Client-ID': CLIENT_ID,
        'Authorization': `Bearer ${appToken}`,
        'Accept': 'application/json'
      },
      timeout: 10000
    });

    const { token, sig, mobile_restricted } = r.data || {};
    if (!token || !sig) {
      return res.status(502).send('Failed to obtain token/sig from Twitch for channel.');
    }

    // 3) build usher (ttvnw) m3u8 url
    const p = Math.floor(Math.random() * 1e7);
    const tokenEncoded = encodeURIComponent(token);
    const usherUrl = `https://usher.ttvnw.net/api/channel/hls/${encodeURIComponent(id)}.m3u8?player=twitchweb&token=${tokenEncoded}&sig=${sig}&allow_source=true&allow_audio_only=true&type=any&p=${p}`;

    // 4) fetch the m3u8 and proxy it back (so client gets content-type and no CORS trouble)
    const m3u8Resp = await axios.get(usherUrl, {
      responseType: 'text',
      timeout: 10000,
      headers: {
        'Client-ID': CLIENT_ID,
        'Authorization': `Bearer ${appToken}`
      },
      validateStatus: status => status >= 200 && status < 500
    });

    if (m3u8Resp.status >= 400) {
      return res.status(502).send(`Twitch/Usher returned ${m3u8Resp.status}`);
    }

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    // optional: cache-control short time
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    return res.send(m3u8Resp.data);

  } catch (err) {
    console.error('Error /player.m3u8:', err?.response?.data || err.message);
    return res.status(500).send('Internal server error: ' + (err.message || 'unknown'));
  }
});

// optional root to show usage
app.get('/', (req, res) => {
  res.send('Usage: /player.m3u8?id=<twitch_channel>');
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
