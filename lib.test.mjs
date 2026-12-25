import assert from "node:assert/strict";
import test from "node:test";
import { articleToMarkdown, fetchTweet, isXMedia, tweetId, tweetToMarkdown } from "./lib.mjs";

test("finds the tweet ID in any link shape", () => {
  const link = "https://x.com/jack/status/20?s=20";
  for (const input of [link, link + link, "20", " https://twitter.com/i/web/status/20 ", "https://fixupx.com/jack/status/20/photo/1"]) {
    assert.equal(tweetId(input), "20");
  }
  assert.throws(() => tweetId("https://x.com/jack"), /Not a tweet link/);
});

test("only trusts X's media host", () => {
  assert.ok(isXMedia("https://pbs.twimg.com/media/a.jpg"));
  for (const url of ["http://pbs.twimg.com/a", "https://twimg.com.evil.com/a", "file:///etc/passwd", "nope"]) assert.ok(!isXMedia(url));
});

test("renders article links, lists and images", () => {
  const md = articleToMarkdown({
    title: "T",
    media_entities: [{ media_id: "9", media_info: { original_img_url: "https://pbs.twimg.com/media/a.jpg" } }],
    content: {
      entityMap: [
        { key: "0", value: { type: "LINK", data: { url: "https://a.co" } } },
        { key: "1", value: { type: "LINK", data: { url: "https://b.co" } } },
        { key: "2", value: { type: "MEDIA", data: { mediaItems: [{ mediaId: "9" }] } } },
      ],
      blocks: [
        { type: "unordered-list-item", text: "one two", entityRanges: [{ key: 0, offset: 0, length: 3 }, { key: 1, offset: 4, length: 3 }] },
        { type: "atomic", text: " ", entityRanges: [{ key: 2, offset: 0, length: 1 }] },
      ],
    },
  });
  assert.equal(md, "# T\n\n- [one](https://a.co) [two](https://b.co)\n\n[image: https://pbs.twimg.com/media/a.jpg]");
});

test("survives a deleted quoted tweet", () => {
  const md = tweetToMarkdown({ author: { name: "A", screen_name: "a" }, created_at: "now", url: "u", text: "hi", quote: { type: "tombstone", message: "Deleted" } });
  assert.match(md, /> \[Deleted\]/);
});

test("falls back to X's embed endpoint only when FxTwitter is down", async (t) => {
  const embed = {
    url: "https://x.com/a/status/20",
    author_name: "A",
    author_url: "https://x.com/a",
    html: '<blockquote class="twitter-tweet"><p lang="en">it&#39;s &lt;b&gt;<br><a href="https://t.co/x">link</a></p>&mdash; A (@a) <a href="https://x.com/a/status/20">March 21, 2006</a></blockquote>',
  };
  let fxStatus = 503;
  t.mock.method(globalThis, "fetch", async (url) =>
    url.startsWith("https://publish.x.com/") ? Response.json(embed) : new Response("", { status: fxStatus }));

  const { thread, textOnly } = await fetchTweet("20");
  assert.ok(textOnly);
  assert.equal(tweetToMarkdown(thread[0]), "**A** (@a), March 21, 2006\nhttps://x.com/a/status/20\n\nit's <b>\nlink");

  fxStatus = 404;
  await assert.rejects(fetchTweet("20"), /not found/);
});
