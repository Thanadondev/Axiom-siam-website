/** a box held to a thing in a hall scene (lib/hall places it every frame, by its `at`) */
export interface SceneTag {
  id: string;
  /** the scene's name for the thing: "printer:fox4h", "sel", "cartons" */
  at: string;
  title: React.ReactNode;
  value?: React.ReactNode;
  on?: boolean;
  /** a count, under its thing and without a stem */
  small?: boolean;
  onPick?: () => void;
}

export default function HallTags({ tags }: { tags: SceneTag[] }) {
  return (
    <>
      {tags.map(t => {
        const body = <><b>{t.title}</b>{t.value != null && <span className="v">{t.value}</span>}</>;
        const data = { "data-tag": t.id, "data-on": t.on ? "" : undefined, "data-small": t.small ? "" : undefined };
        // (hidden by its style until it has a place)
        return t.onPick
          ? <button key={t.id} type="button" className="st-tag" aria-pressed={!!t.on} onClick={t.onPick} {...data}>{body}</button>
          : <div key={t.id} className="st-tag" {...data}>{body}</div>;
      })}
    </>
  );
}
