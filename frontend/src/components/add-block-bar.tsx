import { mediaLabels, type MediaType } from '@/lib/blocks';

export function AddBlockBar({ busy, onText, onMedia }: {
  busy: boolean;
  onText: () => void;
  onMedia: (type: MediaType) => void;
}) {
  return (
    <div id="capsule-add-block" className="add-blocks" aria-label="Add block">
      <span>Add block</span>
      <div className="block-buttons">
        <button className="outline" type="button" onClick={onText} disabled={busy}>+ Text</button>
        {(Object.keys(mediaLabels) as MediaType[]).map(type =>
          <button className="outline" type="button" key={type} onClick={() => onMedia(type)} disabled={busy}>
            + {mediaLabels[type]}
          </button>)}
      </div>
      <small>Drag to reorder</small>
    </div>
  );
}
