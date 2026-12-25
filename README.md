# tweet-reader-mcp

Paste an X (Twitter) link, and your AI assistant reads it. No API key, no login, no browser window.

X blocks normal web fetches, so assistants either give up on tweet links or open a browser. This MCP server has one tool, `read_tweet`, which returns:

- the author's **whole thread**
- **articles** in full, as Markdown with links and images
- **photos**, as pictures the model can see
- **videos**, as one picture with 12 frames across the clip, plus the MP4 link
- quoted tweets, polls, link cards and community notes
- the first page of **replies**, when asked

## Install

Needs [Node.js](https://nodejs.org) 20 or later.

**Claude Code**

```sh
claude mcp add tweet-reader -s user -- npx -y github:Lufi3x/tweet-reader-mcp
```

**Claude Desktop, Cursor and other MCP clients**

```json
{
  "mcpServers": {
    "tweet-reader": {
      "command": "npx",
      "args": ["-y", "github:Lufi3x/tweet-reader-mcp"]
    }
  }
}
```

For video frames, also install [ffmpeg](https://ffmpeg.org) (`brew install ffmpeg`). Without it you get the video's cover image.

Then paste a link: *"What does this say? https://x.com/jack/status/20"*

## Limits

- Public tweets only. Private, deleted and login-only tweets return a clear error.
- It cannot search, list a user's tweets, or post.
- At most 8 images per call. The rest are given as links.
- Video sound is not transcribed.

## Privacy

Tweets come from the free public [FxTwitter API](https://docs.fxembed.com/api/introduction), so that service sees the ID of each tweet you read. Images and videos are downloaded directly from X. If FxTwitter is down, the server asks X's own embed endpoint instead, which returns only the tweet's text. Nothing else is sent anywhere.

This is an unofficial project, not affiliated with X or FxEmbed. Thanks to the [FxEmbed](https://github.com/FxEmbed/FxEmbed) team for the API.

## Türkçe

X (Twitter) linkini yapıştırın, yapay zekâ asistanınız okusun. API anahtarı, giriş ya da tarayıcı gerekmez. Zinciri, makaleyi, fotoğrafları ve videodan kareleri getirir. Claude Code için kurulum:

```sh
claude mcp add tweet-reader -s user -- npx -y github:Lufi3x/tweet-reader-mcp
```

## License

MIT
