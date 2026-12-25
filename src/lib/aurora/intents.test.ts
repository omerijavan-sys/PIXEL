import { describe, expect, test } from "bun:test";
import { cleanRequest, parseIntent } from "./intents";

describe("Aurora's spoken requests", () => {
  test("drops the wake words and politeness", () => {
    expect(cleanRequest("Hey Aurora, could you play Sukari please.")).toBe("play sukari");
    expect(cleanRequest("Aurora open messages")).toBe("open messages");
  });

  test("plays a song or a shelf", () => {
    expect(parseIntent("Hey Aurora play Sukari by Zuchu")).toEqual({ type: "play", query: "sukari by zuchu" });
    expect(parseIntent("play some gospel music")).toEqual({ type: "shelf", shelf: "gospel" });
    expect(parseIntent("play Kenyan songs")).toEqual({ type: "shelf", shelf: "kenya" });
    expect(parseIntent("play some music")).toEqual({ type: "shelf", shelf: "popular" });
    expect(parseIntent("put on amapiano")).toEqual({ type: "shelf", shelf: "amapiano" });
  });

  test("controls what's playing", () => {
    expect(parseIntent("next song")).toEqual({ type: "next" });
    expect(parseIntent("skip")).toEqual({ type: "next" });
    expect(parseIntent("play it again")).toEqual({ type: "replay" });
    expect(parseIntent("pause the music")).toEqual({ type: "pause" });
    expect(parseIntent("resume")).toEqual({ type: "resume" });
  });

  test("is the DJ", () => {
    expect(parseIntent("be the DJ")).toEqual({ type: "dj", shelf: "popular" });
    expect(parseIntent("Aurora, be my DJ with some afrobeats")).toEqual({ type: "dj", shelf: "africa" });
    expect(parseIntent("stop being the DJ")).toEqual({ type: "dj_off" });
  });

  test("opens pages", () => {
    expect(parseIntent("open my messages")).toEqual({ type: "navigate", path: "/messages", page: "messages" });
    expect(parseIntent("take me to the marketplace")).toEqual({ type: "navigate", path: "/marketplace", page: "marketplace" });
    expect(parseIntent("go to settings")).toEqual({ type: "navigate", path: "/settings", page: "settings" });
  });

  test("everything else is a chat with Aurora", () => {
    expect(parseIntent("tell me a story about a lion")).toEqual({ type: "chat" });
    expect(parseIntent("explain how rainbows form")).toEqual({ type: "chat" });
    expect(parseIntent("open the pod bay doors")).toEqual({ type: "chat" });
  });
});
