require("../klivebox-sim-guard.cjs");
// node --env-file=.env --import tsx --test scripts/live-tests/live-share.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {
  LIVE_SLOGAN_MAX, LIVE_SHARE_CARDS, liveRoomPath, liveShareCard, liveSharePath, liveShareTitle,
  normalizeLiveSlogan, sloganLayout, shareLiveChannelOnKakao,
} = require("../../src/lib/live/share.ts");

test("슬로건이 없는 방송은 대문과 시청 화면에 서로 다른 기본 카드가 나온다", () => {
  assert.notEqual(LIVE_SHARE_CARDS.channel.image, LIVE_SHARE_CARDS.watch.image);
  assert.notEqual(LIVE_SHARE_CARDS.channel.slogan, LIVE_SHARE_CARDS.watch.slogan);
  for (const kind of ["channel", "watch"]) {
    const expected = LIVE_SHARE_CARDS[kind];
    const image = fs.readFileSync("public" + expected.image);
    assert.equal(image.readUInt16BE(0), 0xffd8);
    for (const empty of [undefined, null, "", " \t\n "]) {
      const card = liveShareCard(kind, "channel1", empty);
      assert.equal(card.image, expected.image);
      assert.equal(card.slogan, expected.slogan);
      assert.ok(card.description.startsWith(expected.slogan));
    }
  }
});

test("대문과 시청 링크를 구분하고 입력 문구는 이미지 주소에 직접 넣지 않는다", () => {
  assert.equal(liveRoomPath("room1", "channel"), "/live-room/room1");
  assert.equal(liveRoomPath("room1", "watch"), "/live-room/room1/watch");
  assert.notEqual(liveRoomPath("room1", "watch"), liveRoomPath("room2", "watch"));
  assert.equal(liveSharePath("a1", "channel"), "/live/a1");
  assert.equal(liveSharePath("a1", "watch"), "/live/a1/watch");
  assert.equal(liveShareTitle("watch", "상점", "봄 신상품"), "봄 신상품 | 상점");
  for (const kind of ["channel", "watch"]) {
    const card = liveShareCard(kind, "a1", "  봄을  담은\n가방 & 선물  ");
    assert.equal(card.slogan, "봄을 담은 가방 & 선물");
    assert.ok(card.description.startsWith(card.slogan));
    assert.equal(card.image, "/api/live/a1/share-card/" + kind + ".png");
  }
});

test("한글 30자와 이모지를 포함하는 슬로건이 세 줄 안에 들어간다", () => {
  assert.equal(LIVE_SLOGAN_MAX, 30);
  assert.equal(normalizeLiveSlogan("봄"), "봄");
  for (const value of ["봄", "새로운 봄을 만나요", "오늘만❤️함께해요", "가".repeat(LIVE_SLOGAN_MAX)]) {
    const { lines, fontSize } = sloganLayout(value);
    assert.ok(lines.length >= 1 && lines.length <= 3);
    assert.ok(lines.every(line => line && !line.startsWith("\ufe0f")));
    assert.equal(lines.join("").replaceAll(" ", ""), value.replaceAll(" ", ""));
    assert.ok(fontSize > 0 && fontSize <= 68);
  }
});

test("카카오 공유에 공개 이미지와 링크를 전달하고 SDK가 없으면 기본 공유로 넘긴다", () => {
  const url = "https://live.example.test/live/a1";
  let message;
  globalThis.window = {};
  try {
    assert.equal(shareLiveChannelOnKakao("상점", url, "a1"), false);
    window.Kakao = { Share: { sendDefault: feed => { message = feed; } } };
    assert.equal(shareLiveChannelOnKakao("상점", url, "a1", "함께 골라요"), true);
    assert.equal(message.objectType, "feed");
    assert.equal(message.content.imageUrl, "https://live.example.test/api/live/a1/share-card/channel.png");
    assert.equal(message.content.imageWidth, 1200);
    assert.equal(message.content.imageHeight, 630);
    assert.ok(message.content.description.startsWith("함께 골라요"));
    assert.deepEqual(message.content.link, { webUrl: url, mobileWebUrl: url });
  } finally {
    delete globalThis.window;
  }
});
