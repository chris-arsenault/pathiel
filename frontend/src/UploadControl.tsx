import { Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { operation } from "./api";
import { ErrorMessage } from "./components";

/** A stored file: where readers find it, and the Markdown that links it. */
export type Uploaded = { url: string; markdown: string };

type Grant = Uploaded & {
  upload: { method: string; url: string; headers: Record<string, string> };
};

/**
 * Store one file: ask Pathiel for an upload address, then send the bytes straight to file
 * storage. The file is public at the returned address once this resolves.
 */
async function uploadFile(file: File): Promise<Uploaded> {
  const grant = await operation<Grant>("create_upload", {
    filename: file.name,
    content_type: file.type,
    bytes: file.size,
  });
  const sent = await fetch(grant.upload.url, {
    method: grant.upload.method,
    headers: grant.upload.headers,
    body: file,
  });
  if (!sent.ok) {
    throw new Error(`File storage refused ${file.name} (${sent.status}). Try again.`);
  }
  return { url: grant.url, markdown: grant.markdown };
}

type Progress = { sending: boolean; note: string; error: string | null };
const IDLE: Progress = { sending: false, note: "", error: null };

/** A button that uploads the chosen file and hands its public address to the form. */
export function UploadControl({
  label = "Upload a file",
  done,
  onUploaded,
}: {
  label?: string;
  done: string;
  onUploaded: (file: Uploaded) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<Progress>(IDLE);
  // The form can change while a file is on its way; the result goes to the form as it is then.
  const deliver = useRef(onUploaded);
  useEffect(() => {
    deliver.current = onUploaded;
  }, [onUploaded]);

  const choose = useCallback(() => input.current?.click(), []);
  const send = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) {
        return;
      }
      setProgress({ sending: true, note: `Uploading ${file.name}…`, error: null });
      try {
        const uploaded = await uploadFile(file);
        deliver.current(uploaded);
        setProgress({ sending: false, note: done, error: null });
      } catch (err) {
        const error = err instanceof Error ? err.message : "The upload failed.";
        setProgress({ sending: false, note: "", error });
      }
    },
    [done]
  );

  return (
    <div className="upload-control">
      <input ref={input} type="file" hidden aria-label={label} onChange={send} />
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={progress.sending}
        onClick={choose}
      >
        <Upload size={14} aria-hidden="true" /> {label}
      </button>
      <span className="upload-note" role="status">
        {progress.note}
      </span>
      <ErrorMessage error={progress.error} />
    </div>
  );
}

/** Upload a file and add its link as a new paragraph at the end of a Markdown body. */
export function BodyUpload({ body, onBody }: { body: string; onBody: (next: string) => void }) {
  const add = useCallback(
    (file: Uploaded) => {
      const text = body.trimEnd();
      onBody(text ? `${text}\n\n${file.markdown}\n` : `${file.markdown}\n`);
    },
    [body, onBody]
  );
  return (
    <UploadControl
      label="Upload an image or file"
      done="Added at the end of the text. Describe it, and move the line to where it belongs."
      onUploaded={add}
    />
  );
}

/** Upload a file and use its public address as a link field's value. */
export function LinkUpload({ onLink }: { onLink: (url: string) => void }) {
  const fill = useCallback((file: Uploaded) => onLink(file.url), [onLink]);
  return (
    <UploadControl
      label="Upload the file instead"
      done="The link now points to the uploaded file."
      onUploaded={fill}
    />
  );
}
