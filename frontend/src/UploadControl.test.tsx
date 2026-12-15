import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BodyUpload, LinkUpload } from "./UploadControl";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PUBLIC = "https://media.example.test/abc/loss-curve.png";
const GRANT = {
  url: PUBLIC,
  markdown: `![Describe the image](${PUBLIC})`,
  upload: {
    method: "PUT",
    url: "https://bucket.example.test/abc/loss-curve.png?X-Amz-Signature=1",
    headers: { "Content-Type": "image/png" },
  },
};

type Call = { url: string; init?: RequestInit };

/** Pathiel answers the request for an address; file storage answers the PUT. */
function stubServers(grant: { status: number; body: unknown }, storage: number) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return url.endsWith("/create_upload")
        ? new Response(JSON.stringify(grant.body), {
            status: grant.status,
            headers: { "content-type": "application/json" },
          })
        : new Response(null, { status: storage });
    })
  );
  return calls;
}

function Body({ start }: { start: string }) {
  const [body, setBody] = useState(start);
  return (
    <>
      <textarea aria-label="Text" value={body} onChange={(e) => setBody(e.target.value)} />
      <BodyUpload body={body} onBody={setBody} />
    </>
  );
}

const image = () => new File(["12345"], "Loss curve.png", { type: "image/png" });
const choose = (file: File) =>
  fireEvent.change(screen.getByLabelText(/^Upload/, { selector: "input" }), {
    target: { files: [file] },
  });
const text = () => (screen.getByLabelText("Text") as HTMLTextAreaElement).value;

describe("uploading from a form", () => {
  it("asks for an address, sends the file there and adds its link to the text", async () => {
    const calls = stubServers({ status: 200, body: GRANT }, 200);
    render(<Body start="Intro." />);
    const file = image();
    choose(file);
    await screen.findByText(/Added at the end of the text/);
    expect(text()).toBe(`Intro.\n\n![Describe the image](${PUBLIC})\n`);

    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      filename: "Loss curve.png",
      content_type: "image/png",
      bytes: 5,
    });
    expect(calls[1].url).toBe(GRANT.upload.url);
    expect(calls[1].init?.method).toBe("PUT");
    expect(calls[1].init?.headers).toEqual({ "Content-Type": "image/png" });
    // The bytes go to file storage as they are, with no sign-in attached.
    expect(calls[1].init?.body).toBe(file);
  });

  it("keeps what the author typed while the file was on its way", async () => {
    stubServers({ status: 200, body: GRANT }, 200);
    render(<Body start="" />);
    choose(image());
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "Typed meanwhile." } });
    await screen.findByText(/Added at the end of the text/);
    expect(text()).toBe(`Typed meanwhile.\n\n![Describe the image](${PUBLIC})\n`);
  });

  it("shows Pathiel's reason when a file is not accepted, and changes nothing", async () => {
    const calls = stubServers(
      { status: 400, body: { error: "content_type 'text/html' cannot be uploaded." } },
      200
    );
    render(<Body start="Intro." />);
    choose(new File(["<p>"], "page.html", { type: "text/html" }));
    expect((await screen.findByRole("alert")).textContent).toContain("cannot be uploaded");
    expect(calls).toHaveLength(1);
    expect(text()).toBe("Intro.");
    await waitFor(() => expect(screen.getByRole("button")).toHaveProperty("disabled", false));
  });

  it("reports a file that storage refuses, and changes nothing", async () => {
    stubServers({ status: 200, body: GRANT }, 403);
    render(<Body start="Intro." />);
    choose(image());
    expect((await screen.findByRole("alert")).textContent).toContain("refused Loss curve.png");
    expect(text()).toBe("Intro.");
  });

  it("sends the type Pathiel settled when the browser reports none", async () => {
    const headers = { "Content-Type": "application/x-ipynb+json" };
    const calls = stubServers(
      { status: 200, body: { ...GRANT, upload: { ...GRANT.upload, headers } } },
      200
    );
    render(<Body start="" />);
    choose(new File(["{}"], "week-3.ipynb", { type: "" }));
    await screen.findByText(/Added at the end of the text/);
    expect(JSON.parse(String(calls[0].init?.body)).content_type).toBe("");
    expect(calls[1].init?.headers).toEqual(headers);
  });

  it("fills a link field with the uploaded file's address", async () => {
    stubServers({ status: 200, body: { ...GRANT, markdown: `[paper.pdf](${PUBLIC})` } }, 200);
    const onLink = vi.fn();
    render(<LinkUpload onLink={onLink} />);
    choose(new File(["%PDF"], "paper.pdf", { type: "application/pdf" }));
    await screen.findByText("The link now points to the uploaded file.");
    expect(onLink).toHaveBeenCalledWith(PUBLIC);
  });
});
