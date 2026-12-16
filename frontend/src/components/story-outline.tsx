import { blockNumber, blockPreview, type StoryBlock } from '@/lib/blocks';

export function StoryOutline({ blocks, sealed }: { blocks: StoryBlock[]; sealed: boolean }) {
  return (
    <section className="editor-outline">
      <h2 className="eyebrow">Story outline</h2>
      {sealed ? <p>The story is sealed.</p> : blocks.length === 0 ? <p>Your blocks will appear here.</p>
        : <ol>{blocks.map(block => <li key={block.id}>
          <a href={'#block-' + encodeURIComponent(block.id)}><span>{blockNumber(block.position)}</span>{blockPreview(block)}</a>
        </li>)}</ol>}
    </section>
  );
}
