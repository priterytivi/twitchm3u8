const express = require("express");
const axios = require("axios");

const app = express();

const PORT = process.env.PORT || 3000;
const CLIENT_ID = process.env.CLIENT_ID;
const CLIENT_SECRET = process.env.CLIENT_SECRET;

// Nếu chưa đặt biến môi trường
if (!CLIENT_ID || !CLIENT_SECRET) {
  console.log("⚠ Missing CLIENT_ID hoặc CLIENT_SECRET");
  process.exit(1);
}

// Cache token app
let appToken = null;
let tokenExpire = 0;

async function getAppToken() {
  const now = Date.now();
  if (appToken && tokenExpire > now) return appToken;

  const url = `https://id.twitch.tv/oauth2/token?client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}&grant_type=client_credentials`;
  const res = await axios.post(url);
  appToken = res.data.access_token;
  tokenExpire = now + (res.data.expires_in - 60) * 1000;

  return appToken;
}

app.get("/player.m3u8", async (req, res) => {
  const channel = req.query.id;
  if (!channel) return res.status(400).send("Missing id");

  try {
    const token = await getAppToken();

    // 1) Gọi API Twitch Helix để lấy thông tin stream
    const streamInfo = await axios.get(
      `https://api.twitch.tv/helix/streams?user_login=${channel}`,
      {
        headers: {
          "Client-ID": CLIENT_ID,
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (!streamInfo.data.data.length) {
      return res.status(404).send("# Channel is offline or not found");
    }

    // 2) Gọi usher để lấy playlist
    const p = Math.floor(Math.random() * 9999999);
    const usherUrl =
      `https://usher.ttvnw.net/api/channel/hls/${channel}.m3u8` +
      `?client_id=${CLIENT_ID}` +
      `&token=${token}` +
      `&sig=dummysig` +
      `&allow_source=true&allow_audio_only=true&type=any&p=${p}`;

    const m3u8 = await axios.get(usherUrl, {
      responseType: "text",
      validateStatus: () => true,
    });

    res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    return res.send(m3u8.data);
  } catch (err) {
    console.log("Error:", err.response?.data || err.message);
    return res.status(500).send("Server error: " + err.message);
  }
});

app.get("/", (req, res) => {
  res.send("Usage: /player.m3u8?id=<twitch_channel>");
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
