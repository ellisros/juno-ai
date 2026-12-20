import type { ConversationMeta } from '@shared/types'
import * as Ic from './icons'
import { dayOf } from './ui'

export function HistoryDrawer({ list, activeId, onOpen, onNew, onRemove, onClose }: {
  list: ConversationMeta[]; activeId: string | null; onOpen(id: string): void; onNew(): void; onRemove(id: string): void; onClose(): void
}) {
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" aria-label="Conversations">
        <div className="drawer-head">
          <h2>Conversations</h2>
          <button className="btn" onClick={() => { onNew(); onClose() }}><Ic.Plus /> New</button>
        </div>
        {list.length === 0 && <p className="muted pad">Nothing here yet. Say hello and your conversations will show up.</p>}
        <ul>
          {list.map((c) => (
            <li key={c.id} className={c.id === activeId ? 'on' : ''}>
              <button className="item" onClick={() => { onOpen(c.id); onClose() }}>
                <span className="t">{c.title}</span><span className="d">{dayOf(c.updatedAt)} · {c.messageCount} messages</span>
              </button>
              <button className="icon sm" aria-label={`Delete ${c.title}`} onClick={() => { if (confirm(`Delete “${c.title}”? This can’t be undone.`)) onRemove(c.id) }}><Ic.Trash /></button>
            </li>
          ))}
        </ul>
      </aside>
    </>
  )
}
