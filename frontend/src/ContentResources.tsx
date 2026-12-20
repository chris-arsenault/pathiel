import { Link, useSearchParams } from "react-router-dom";
import { ExternalLink, Play, X } from "lucide-react";
import { itemHref, operation } from "./api";
import { useLoad, useToggle } from "./hooks";
import { Fold, KindIcon } from "./components";
import { youtubeEmbed } from "./media";
import type { ContentDetail, Context, ResourceData, ResourceUse, TopicData } from "./types";

function clock(seconds?: number | null): string | null {
  if (seconds == null) {
    return null;
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

function segment(use: ResourceUse): string {
  const start = clock(use.start_seconds);
  const end = clock(use.end_seconds);
  let range = "";
  if (start) {
    range = end ? `${start}–${end}` : `from ${start}`;
  }
  return [use.locator, range].filter(Boolean).join(" · ");
}

function citation(data: ResourceData | null): string {
  if (!data) {
    return "";
  }
  const authors =
    data.authors.length > 2 ? `${data.authors[0]} et al.` : data.authors.join(" and ");
  return [authors, data.publication].filter(Boolean).join(", ");
}

function useResource(id: string) {
  const loaded = useLoad(
    () =>
      operation<{ content: ContentDetail }>("read", { id, include_personal: false }).then(
        (r) => r.content.document
      ),
    `resource:${id}`
  );
  const doc = loaded.data;
  return { doc, data: doc?.data.type === "resource" ? (doc.data as ResourceData) : null };
}

function SourceActions({
  embed,
  url,
  title,
  playing,
  onToggle,
}: {
  embed: string | null;
  url: string | undefined;
  title: string;
  playing: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="source-actions">
      {embed && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onToggle}>
          {playing ? <X size={14} /> : <Play size={14} />}
          {playing ? "Close" : "Watch here"}
        </button>
      )}
      {url && (
        <a
          className="icon-button"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${title} in a new tab`}
        >
          <ExternalLink size={15} />
        </a>
      )}
    </div>
  );
}

function Player({ src, title }: { src: string; title: string }) {
  return (
    <div className="player">
      <iframe
        title={title}
        src={src}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        allow="encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
      />
    </div>
  );
}

export function SourceItem({
  use,
  fallbackTitle,
  label,
  target,
}: {
  use: ResourceUse;
  fallbackTitle: string;
  label?: string;
  target?: string;
}) {
  const [params] = useSearchParams();
  const pathId = params.get("path");
  const player = useToggle();
  const { doc, data } = useResource(use.resource_id);
  const title = doc?.title ?? fallbackTitle;
  const embed = data ? youtubeEmbed(data.url, use.start_seconds, use.end_seconds) : null;
  const where = segment(use);

  return (
    <li className="source">
      <KindIcon kind="resource" />
      <div className="row-main">
        <Link
          className="row-title"
          to={itemHref(use.resource_id, pathId)}
          target={target}
          rel="noopener"
        >
          {title}
        </Link>
        <span className="route-meta">{label}</span>
        {data && <span className="source-cite">{citation(data)}</span>}
        {use.purpose && <p className="source-purpose">{use.purpose}</p>}
        {where && <span className="source-where">{where}</span>}
        {player.on && embed && <Player src={embed} title={title} />}
      </div>
      <SourceActions
        embed={embed}
        url={data?.url}
        title={title}
        playing={player.on}
        onToggle={player.toggle}
      />
    </li>
  );
}

export function Sources({
  ctx,
  topic,
  folded = false,
}: {
  ctx: Context;
  topic: TopicData;
  folded?: boolean;
}) {
  if (topic.resources.length === 0) {
    return null;
  }
  const title = (id: string) => ctx.related.find((r) => r.id === id)?.title ?? id;
  const core = topic.resources.filter((r) => r.core);
  const extra = topic.resources.filter((r) => !r.core);
  const body = (
    <>
      {core.length > 0 && (
        <ul className="sources">
          {core.map((r, i) => (
            <SourceItem
              key={`${r.resource_id}-${i}`}
              use={r}
              fallbackTitle={title(r.resource_id)}
            />
          ))}
        </ul>
      )}
      {extra.length > 0 && (
        <>
          {core.length > 0 && <h3 className="subhead">Additional</h3>}
          <ul className="sources">
            {extra.map((r, i) => (
              <SourceItem
                key={`${r.resource_id}-${i}`}
                use={r}
                fallbackTitle={title(r.resource_id)}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
  if (folded) {
    return (
      <section className="doc-section">
        <Fold label="Further watching & reading" count={topic.resources.length}>
          {body}
        </Fold>
      </section>
    );
  }
  return (
    <section className="doc-section" aria-labelledby="sources-heading">
      <h2 id="sources-heading">Further watching &amp; reading</h2>
      {body}
    </section>
  );
}
