import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const API = "https://api.fxtwitter.com/2";
const MAX_IMAGES = 8;

export function tweetId(input) {
  const id = input.trim().match(/^\d+$|(?<=\/(?:status|statuses|article)\/)\d+/)?.[0];
  if (!id) throw new Error("Not a tweet link. Expected something like https://x.com/user/status/123");
  return id;
}

// Media URLs come from a third party, so only X's own media host is ever fetched.
export function isXMedia(url) {
  const u = URL.canParse(url) && new URL(url);
  return !!u && u.protocol === "https:" && u.hostname.endsWith(".twimg.com");
}

const articleImages = (article) =>
  new Map((article.media_entities ?? []).map((m) => [m.media_id, m.media_info?.original_img_url ?? m.media_info?.media_url_https]));

export function articleToMarkdown(article) {
  const entities = new Map((article.content?.entityMap ?? []).map((e) => [String(e.key), e.value]));
  const images = articleImages(article);
  const prefix = { "header-one": "# ", "header-two": "## ", "header-three": "### ", "unordered-list-item": "- ", "ordered-list-item": "1. ", blockquote: "> " };

  const blocks = (article.content?.blocks ?? []).map((block) => {
    const ranges = (block.entityRanges ?? []).map((r) => ({ ...r, ...entities.get(String(r.key)) }));
    if (block.type === "atomic") {
      return ranges.map(({ type, data }) => {
        if (type === "MARKDOWN") return data.markdown;
        if (type === "TWEET") return `https://x.com/i/status/${data.tweetId}`;
        if (type === "MEDIA") return data.mediaItems.map((m) => `[image: ${images.get(m.mediaId) ?? "unavailable"}]`).join("\n");
        return "";
      }).join("\n");
    }
    let text = block.text;
    // Right to left, so earlier offsets stay valid.
    for (const r of ranges.sort((a, b) => b.offset - a.offset)) {
      if (r.type !== "LINK") continue;
      const end = r.offset + r.length;
      text = `${text.slice(0, r.offset)}[${text.slice(r.offset, end)}](${r.data.url})${text.slice(end)}`;
    }
    return (prefix[block.type] ?? "") + text;
  });
  return [`# ${article.title}`, ...blocks.filter(Boolean)].join("\n\n");
}

const mp4 = (video, maxBitrate) => {
  const files = (video.formats ?? []).filter((f) => f.container === "mp4").sort((a, b) => (a.bitrate ?? 0) - (b.bitrate ?? 0));
  return (files.findLast((f) => (f.bitrate ?? 0) <= maxBitrate) ?? files[0])?.url ?? video.url;
};

export function tweetToMarkdown(t) {
  if (t.type === "tombstone") return `[${t.message}]`;
  const stats = ["likes", "reposts", "replies", "views"].filter((k) => t[k] != null).map((k) => `${t[k]} ${k}`).join(", ");
  const out = [`**${t.author.name}** (@${t.author.screen_name}), ${t.created_at}\n${t.url}${stats && `\n${stats}`}`];
  if (t.replying_to) out.push(`Replying to @${t.replying_to.screen_name}: https://x.com/i/status/${t.replying_to.status}`);
  if (t.text) out.push(t.text);
  if (t.article) out.push(articleToMarkdown(t.article));
  for (const m of t.media?.all ?? []) {
    if (m.type === "photo") out.push(`[photo: ${m.url}]${m.altText ? ` ${m.altText}` : ""}`);
    else if (m.formats) out.push(`[${m.type}, ${Math.round(m.duration ?? 0)}s: ${mp4(m, 3e6)}]`);
  }
  if (t.poll) out.push(`Poll (${t.poll.total_votes} votes)\n${t.poll.choices.map((c) => `- ${c.label}: ${c.percentage}%`).join("\n")}`);
  if (t.card) out.push(`Link: ${[t.card.title, t.card.description, t.card.url].filter(Boolean).join(" | ")}`);
  if (t.community_note) out.push(`Community note: ${t.community_note.text}`);
  if (t.quote) out.push(`Quoted tweet:\n${tweetToMarkdown(t.quote).replace(/^/gm, "> ")}`);
  return out.join("\n\n");
}

async function fromFxTwitter(id, withReplies) {
  const res = await fetch(`${API}/${withReplies ? "conversation" : "thread"}/${id}`, {
    headers: { "User-Agent": "tweet-reader-mcp" },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return { thread: data.thread?.length ? data.thread : [data.status], replies: data.replies ?? [] };
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", mdash: "—" };

export function oembedToTweet({ url, author_name, author_url, html }) {
  const plain = (s) =>
    s.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "")
      .replace(/&(?:#(\d+)|(\w+));/g, (all, code, name) => (code ? String.fromCodePoint(code) : ENTITIES[name] ?? all));
  return {
    url,
    author: { name: author_name, screen_name: author_url.split("/").pop() },
    created_at: plain(html.match(/<a [^>]*>([^<]*)<\/a><\/blockquote>/)?.[1] ?? ""),
    text: plain(html.match(/<p[^>]*>(.*?)<\/p>/s)?.[1] ?? ""),
  };
}

// X's official embed endpoint: text only, but it does not depend on FxTwitter.
async function fromOembed(id) {
  const res = await fetch(`https://publish.x.com/oembed?omit_script=1&url=https://x.com/i/status/${id}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { thread: [oembedToTweet(await res.json())], replies: [], textOnly: true };
}

export async function fetchTweet(id, withReplies) {
  let result;
  try {
    result = await fromFxTwitter(id, withReplies);
  } catch (fx) {
    try {
      return await fromOembed(id);
    } catch (x) {
      throw new Error(`Could not read the tweet. FxTwitter: ${fx.message}. X: ${x.message}.`);
    }
  }
  if (!result) throw new Error("Tweet not found: it was deleted, is private, or needs a login to view.");
  return result;
}

const image = (buffer) => ({ type: "image", data: buffer.toString("base64"), mimeType: "image/jpeg" });

async function photo(url) {
  if (!isXMedia(url)) return null;
  const u = new URL(url);
  if (u.hostname === "pbs.twimg.com" && u.pathname.startsWith("/media/")) {
    u.searchParams.set("format", "jpg");
    u.searchParams.set("name", "medium");
  }
  const res = await fetch(u, { signal: AbortSignal.timeout(20_000) });
  return res.ok ? image(Buffer.from(await res.arrayBuffer())) : null;
}

// 12 evenly spaced frames in one picture, read left to right. Falls back to the cover image without ffmpeg.
async function videoFrames(video) {
  const url = mp4(video, 1e6);
  if (isXMedia(url) && video.duration) {
    try {
      const { stdout } = await run(
        "ffmpeg",
        ["-v", "error", "-i", url, "-vf", `fps=${12 / video.duration},scale=400:-2,tile=4x3`, "-frames:v", "1", "-f", "mjpeg", "-"],
        { encoding: "buffer", maxBuffer: 20e6, timeout: 45_000 },
      );
      if (stdout.length) return image(stdout);
    } catch {
      // No ffmpeg, or a very long video: the cover image still helps.
    }
  }
  return video.thumbnail_url ? photo(video.thumbnail_url) : null;
}

export async function loadImages(tweets) {
  const jobs = [];
  for (const t of tweets.flatMap((t) => [t, t.quote]).filter(Boolean)) {
    for (const m of t.media?.all ?? []) {
      if (m.type === "photo") jobs.push(() => photo(m.url));
      else if (m.formats) jobs.push(() => videoFrames(m));
    }
    if (t.article) for (const url of articleImages(t.article).values()) if (url) jobs.push(() => photo(url));
  }
  // One broken image must not lose the text.
  const images = await Promise.all(jobs.slice(0, MAX_IMAGES).map((job) => job().catch(() => null)));
  return { images: images.filter(Boolean), total: jobs.length };
}
