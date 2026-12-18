import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Ref, RepoSnapshot } from '../../src/git/models';
import type { Pipeline, Review } from '../../src/forge/models';
import type { LogRow } from '../../src/protocol/log';
import { contextMenu } from '../shared/ContextMenu';
import { classes, formatDate } from '../shared/format';
import { CiBadge, ReviewBadge } from './ForgeBadges';
import { GraphCell, graphWidth, ROW_HEIGHT } from './GraphCell';
import type { LogState, LogStore } from './logStore';

const OVERSCAN = 12;
const isMac = navigator.platform.toLowerCase().includes('mac');
/** A ref name longer than this shows only its last segment: `../WPL-663`. */
const MAX_NAME = 22;

type RefCategory = 'head' | 'local' | 'remote' | 'tag';
const CATEGORY_ORDER: RefCategory[] = ['head', 'local', 'remote', 'tag'];

/** The refs of one commit by kind, the way the IntelliJ log shows them: one label icon per kind. */
interface CommitRefs {
  head: boolean;
  local: Ref[];
  remote: Ref[];
  tag: Ref[];
}

function collectRefs(refs: Ref[] | undefined, isHead: boolean): CommitRefs | undefined {
  if (!isHead && !refs?.length) return undefined;
  const result: CommitRefs = { head: isHead, local: [], remote: [], tag: [] };
  for (const ref of refs ?? []) result[ref.kind].push(ref);
  return result;
}

function categories(refs: CommitRefs): RefCategory[] {
  return CATEGORY_ORDER.filter((category) => (category === 'head' ? refs.head : refs[category].length > 0));
}

/** The one name written next to the icons: the current branch, else the first branch, else a tag. */
function primaryName(refs: CommitRefs): string {
  const ref = refs.local.find((candidate) => candidate.current) ?? refs.local[0] ?? refs.remote[0] ?? refs.tag[0];
  if (!ref) return 'HEAD';
  if (ref.name.length <= MAX_NAME || !ref.name.includes('/')) return ref.name;
  return `../${ref.name.slice(ref.name.lastIndexOf('/') + 1)}`;
}

/** A label-shaped icon; two outlines when the kind has several refs. */
function RefIcon({ category, multiple }: { category: RefCategory; multiple?: boolean }) {
  const shape = (dx: number) => `M${1.5 + dx},6 L${5 + dx},2.5 H${12.5 + dx} V9.5 H${5 + dx} Z`;
  return (
    <svg class={`ref-icon ref-icon-${category}`} width={multiple ? 18 : 14} height={12} viewBox={`0 0 ${multiple ? 18 : 14} 12`}>
      {multiple && <path d={shape(0)} class="ref-icon-back" />}
      <path d={shape(multiple ? 4 : 0)} />
      <circle cx={multiple ? 9 : 5} cy={6} r={1} />
    </svg>
  );
}

interface RefPopupState {
  refs: CommitRefs;
  x: number;
  y: number;
}

/** Every ref of a commit, by kind, shown while the pointer is over the labels. */
function RefPopup({ popup }: { popup: RefPopupState }) {
  const element = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: popup.x, top: popup.y });
  useLayoutEffect(() => {
    const box = element.current!.getBoundingClientRect();
    const left = Math.max(4, Math.min(popup.x, window.innerWidth - box.width - 4));
    const top = popup.y + box.height > window.innerHeight - 4 ? popup.y - box.height - ROW_HEIGHT - 4 : popup.y;
    setPosition({ left, top: Math.max(4, top) });
  }, [popup]);
  const { refs } = popup;
  return (
    <div ref={element} class="ref-popup" style={position}>
      {refs.head && (
        <div class="ref-popup-item">
          <RefIcon category="head" />
          <span>HEAD</span>
        </div>
      )}
      {refs.local.map((ref) => (
        <div class={classes('ref-popup-item', ref.current && 'current')} key={ref.fullName}>
          <RefIcon category="local" />
          <span>{ref.name}</span>
        </div>
      ))}
      {refs.remote.length > 0 && (
        <div class="ref-popup-item">
          <RefIcon category="remote" multiple={refs.remote.length > 1} />
          <span>{refs.remote.map((ref) => ref.name).join(', ')}</span>
        </div>
      )}
      {refs.tag.length > 0 && (
        <div class="ref-popup-item">
          <RefIcon category="tag" multiple={refs.tag.length > 1} />
          <span>{refs.tag.map((ref) => ref.name).join(', ')}</span>
        </div>
      )}
    </div>
  );
}

interface RowProps {
  store: LogStore;
  row: LogRow;
  refs?: Ref[];
  pipeline?: Pipeline;
  reviews?: Review[];
  isHead: boolean;
  selected: boolean;
  focused: boolean;
  onRefsHover: (popup: RefPopupState | null) => void;
}

function Row({ store, row, refs, pipeline, reviews, isHead, selected, focused, onRefsHover }: RowProps) {
  const commitRefs = useMemo(() => collectRefs(refs, isHead), [refs, isHead]);
  const showPopup = (event: MouseEvent) => {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    onRefsHover(commitRefs ? { refs: commitRefs, x: box.left, y: box.bottom + 2 } : null);
  };
  return (
    <div class={classes('commit-row', selected && 'selected', focused && 'focused', isHead && 'head')} data-hash={row.hash}>
      <div class="commit-subject">
        {row.graph ? <GraphCell graph={row.graph} isHead={isHead} /> : <span style={{ width: graphWidth(undefined) }} />}
        {pipeline && <CiBadge sha={row.hash} pipeline={pipeline} store={store} />}
        <span class="subject-text" title={row.subject}>
          {row.subject}
        </span>
        {reviews?.map((review) => <ReviewBadge review={review} store={store} />)}
        {commitRefs && (
          <span class="commit-refs" onMouseEnter={showPopup} onMouseLeave={() => onRefsHover(null)}>
            <span class="ref-icons">
              {categories(commitRefs).map((category) => (
                <RefIcon
                  key={category}
                  category={category}
                  multiple={category !== 'head' && commitRefs[category].length > 1}
                />
              ))}
            </span>
            <span class="ref-label">{primaryName(commitRefs)}</span>
          </span>
        )}
      </div>
      <div class="commit-author" title={row.email}>
        {row.author}
      </div>
      <div class="commit-date">{formatDate(row.date)}</div>
    </div>
  );
}

function refsByHash(snapshot: RepoSnapshot | null): Map<string, Ref[]> {
  const map = new Map<string, Ref[]>();
  const rank = { local: 0, remote: 1, tag: 2 };
  const refs = [...(snapshot?.refs ?? [])].sort((a, b) => Number(b.current) - Number(a.current) || rank[a.kind] - rank[b.kind]);
  for (const ref of refs) map.set(ref.hash, [...(map.get(ref.hash) ?? []), ref]);
  return map;
}

/** Virtualized commit table with IntelliJ-style selection and keyboard handling. */
export function CommitList({ store, state }: { store: LogStore; state: LogState }) {
  const { rows, selected, focus, snapshot, forge } = state;
  const container = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(400);
  const [refPopup, setRefPopup] = useState<RefPopupState | null>(null);
  const refs = useMemo(() => refsByHash(snapshot), [snapshot]);
  const reviews = useMemo(() => {
    const map = new Map<string, Review[]>();
    for (const review of forge?.reviews ?? []) map.set(review.sha, [...(map.get(review.sha) ?? []), review]);
    return map;
  }, [forge]);

  useLayoutEffect(() => {
    const element = container.current!;
    const observer = new ResizeObserver(() => setHeight(element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const end = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW_HEIGHT) + OVERSCAN);

  useEffect(() => {
    if (state.hasMore && !state.loading && end >= rows.length - 50) void store.loadMore();
  }, [end, rows.length, state.hasMore, state.loading]);

  // Keep the focused row visible while navigating with the keyboard.
  useEffect(() => {
    const index = store.indexOf(focus);
    const element = container.current;
    if (index === -1 || !element) return;
    const top = index * ROW_HEIGHT;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top + ROW_HEIGHT > element.scrollTop + element.clientHeight) element.scrollTop = top + ROW_HEIGHT - element.clientHeight;
  }, [focus]);

  const hashAt = (event: MouseEvent) => (event.target as HTMLElement).closest<HTMLElement>('.commit-row')?.dataset.hash;

  const onClick = (event: MouseEvent) => {
    const hash = hashAt(event);
    if (hash) store.click(hash, { range: event.shiftKey, toggle: isMac ? event.metaKey : event.ctrlKey });
  };

  const onContextMenu = (event: MouseEvent) => {
    const hash = hashAt(event);
    if (!hash) return;
    store.ensureSelected(hash);
    void contextMenu.show(event, store.host.commitMenu(store.selection()), (id) => void store.host.invokeMenu(id));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const page = Math.max(1, Math.floor(height / ROW_HEIGHT) - 1);
    const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page, Home: -rows.length, End: rows.length };
    const hashes = store.selection();
    if (event.key in moves) {
      store.moveFocus(moves[event.key], event.shiftKey);
    } else if (hashes.length === 0) {
      return;
    } else if (event.key === 'Enter') {
      void store.host.openAllDiffs(hashes);
    } else if (event.key === 'F2') {
      void store.host.commitAction('commit.reword', hashes);
    } else if (event.key === 'c' && (isMac ? event.metaKey : event.ctrlKey)) {
      void store.host.commitAction('commit.copyHash', hashes);
    } else {
      return;
    }
    event.preventDefault();
  };

  return (
    <div
      ref={container}
      class="commit-list"
      tabIndex={0}
      onScroll={(event) => {
        setScrollTop((event.currentTarget as HTMLElement).scrollTop);
        setRefPopup(null);
      }}
      onClick={onClick}
      onDblClick={(event) => hashAt(event) && void store.host.openAllDiffs(store.selection())}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
    >
      <div style={{ height: rows.length * ROW_HEIGHT }}>
        <div style={{ transform: `translateY(${start * ROW_HEIGHT}px)` }}>
          {rows.slice(start, end).map((row) => (
            <Row
              key={row.hash}
              store={store}
              row={row}
              pipeline={forge?.pipelines[row.hash]}
              reviews={reviews.get(row.hash)}
              refs={refs.get(row.hash)}
              isHead={row.hash === snapshot?.head.hash}
              selected={selected.has(row.hash)}
              focused={row.hash === focus}
              onRefsHover={setRefPopup}
            />
          ))}
        </div>
      </div>
      {refPopup && <RefPopup popup={refPopup} />}
      {state.ready && rows.length === 0 && !state.loading && <div class="empty">No commits match the filters</div>}
    </div>
  );
}
