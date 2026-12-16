import { blockLabels, blockNumber, blockPreview, type StoryBlock } from '@/lib/blocks';
import { CapsuleDialog } from './capsule-dialog';

export function DeleteBlockDialog({ block, busy, error, onClose, onDelete }: {
  block: StoryBlock;
  busy: boolean;
  error: string;
  onClose: () => void;
  onDelete: () => void;
}) {
  return (
    <CapsuleDialog title={'Delete block ' + blockNumber(block.position) + ' · ' + blockLabels[block.type] + '?'}
      description={'“' + blockPreview(block) + '” will be permanently removed from the story.'} confirmDelete busy={busy} onClose={onClose}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="capsule-actions">
        <button type="button" className="outline" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="button danger-button" disabled={busy} onClick={onDelete}>{busy ? 'Deleting…' : 'Delete block'}</button>
      </div>
    </CapsuleDialog>
  );
}
