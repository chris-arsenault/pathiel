import { describe, expect, it } from "vitest";
import { youtubeEmbed } from "./media";

describe("youtubeEmbed", () => {
  it("converts watch, short, embed, and youtu.be URLs to privacy-enhanced embeds", () => {
    expect(youtubeEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ", 30, 90)).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=30&end=90"
    );
    expect(youtubeEmbed("https://youtu.be/dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?"
    );
    expect(youtubeEmbed("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?"
    );
  });

  it("rejects non-YouTube or invalid URLs", () => {
    expect(youtubeEmbed("https://cs336.stanford.edu/")).toBeNull();
    expect(youtubeEmbed("https://youtube.com/watch?v=short")).toBeNull();
    expect(youtubeEmbed("not a url")).toBeNull();
  });
});
