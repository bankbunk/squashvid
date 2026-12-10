export type SplitArchiveKind = 'rar_part' | 'rar_old' | 'zip_split' | 'ext_num' | 'plain_num';

export interface ParsedSplitToken {
  kind: SplitArchiveKind | 'rar_head_candidate' | 'zip_head_candidate';
  groupKey: string;
  displayName: string;
  partNum: number;
  partLabel: string;
  isHead: boolean;
  formatLabel: string;
  innerExt?: string;
}

export interface SplitArchiveGroup<T> {
  key: string;
  kind: SplitArchiveKind;
  formatLabel: string;
  displayName: string;
  items: T[];
  totalBytes: number | null;
  complete: boolean;
  missingLabels: string[];
  warning: string | null;
}

export interface SplitArchiveOrphanInfo {
  kind: SplitArchiveKind;
  formatLabel: string;
  displayName: string;
  partLabel: string;
  warning: string;
}

const SPLIT_VIDEO_EXTS = new Set([
  'mp4',
  'mkv',
  'mov',
  'avi',
  'webm',
  'm4v',
  'ts',
  'm2ts',
  'mpg',
  'mpeg',
  'wmv',
  'flv',
]);

function splitDirAndBase(rawPath: string): { dir: string; base: string } {
  const norm = (rawPath || '').trim().replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  if (idx === -1) return { dir: '', base: norm };
  return { dir: norm.slice(0, idx + 1), base: norm.slice(idx + 1) };
}

function makeGroupKey(dir: string, stem: string): string {
  return `${dir.toLowerCase()}${stem.trim().toLowerCase()}`;
}

export function parseSplitArchiveToken(rawName: string): ParsedSplitToken | null {
  const { dir, base } = splitDirAndBase(rawName);
  if (!base) return null;

  // 1. Modern WinRAR: <base>.part1.rar / <base>.part01.rar
  const mRarPart = base.match(/^(.+)\.part(\d+)\.rar$/i);
  if (mRarPart) {
    const n = parseInt(mRarPart[2], 10);
    if (n >= 1 && n <= 999) {
      const stem = mRarPart[1].trim();
      return {
        kind: 'rar_part',
        groupKey: `rar_part::${makeGroupKey(dir, stem)}`,
        displayName: stem,
        partNum: n,
        partLabel: `part ${n}`,
        isHead: n === 1,
        formatLabel: 'Split RAR',
      };
    }
  }

  // 2. Legacy RAR volumes: <base>.r00, <base>.r01 (+ <base>.rar head)
  const mRarOld = base.match(/^(.+)\.r(\d{2,3})$/i);
  if (mRarOld) {
    const idx = parseInt(mRarOld[2], 10);
    if (idx >= 0 && idx <= 999) {
      const stem = mRarOld[1].trim();
      return {
        kind: 'rar_old',
        groupKey: `rar_old::${makeGroupKey(dir, stem)}`,
        displayName: stem,
        partNum: idx + 2, // .rar head is 1, .r00 is 2, .r01 is 3
        partLabel: `.r${mRarOld[2]}`,
        isHead: false,
        formatLabel: 'Split RAR',
      };
    }
  }

  // Candidate head for legacy RAR (.rar) — only grouped if sibling .r00+ exists
  const mRarHead = base.match(/^(.+)\.rar$/i);
  if (mRarHead) {
    const stem = mRarHead[1].trim();
    return {
      kind: 'rar_head_candidate',
      groupKey: `rar_old::${makeGroupKey(dir, stem)}`,
      displayName: stem,
      partNum: 1,
      partLabel: '.rar',
      isHead: true,
      formatLabel: 'Split RAR',
    };
  }

  // 3. Split ZIP volumes: <base>.z01, <base>.z02 (+ <base>.zip head)
  const mZipSplit = base.match(/^(.+)\.z(\d{2,3})$/i);
  if (mZipSplit) {
    const n = parseInt(mZipSplit[2], 10);
    if (n >= 1 && n <= 999) {
      const stem = mZipSplit[1].trim();
      return {
        kind: 'zip_split',
        groupKey: `zip_split::${makeGroupKey(dir, stem)}`,
        displayName: stem,
        partNum: n,
        partLabel: `.z${mZipSplit[2]}`,
        isHead: false,
        formatLabel: 'Split ZIP',
      };
    }
  }

  // Candidate head for split ZIP (.zip) — only grouped if sibling .z01+ exists
  const mZipHead = base.match(/^(.+)\.zip$/i);
  if (mZipHead) {
    const stem = mZipHead[1].trim();
    return {
      kind: 'zip_head_candidate',
      groupKey: `zip_split::${makeGroupKey(dir, stem)}`,
      displayName: stem,
      partNum: 100_000, // sorts after .z01, .z02, ...
      partLabel: '.zip',
      isHead: true,
      formatLabel: 'Split ZIP',
    };
  }

  // 4. 7-Zip / Archive / Raw Video numeric splits: <base>.zip.001, <base>.7z.001, <base>.mp4.001
  const mExtNum = base.match(
    /^(.+)\.(zip|7z|rar|tar|gz|xz|bz2|mp4|mkv|mov|avi|webm|m4v|ts|m2ts|mpg|mpeg|wmv|flv)\.(\d{3})$/i,
  );
  if (mExtNum) {
    const n = parseInt(mExtNum[3], 10);
    if (n >= 1 && n <= 999) {
      const stem = mExtNum[1].trim();
      const extLow = mExtNum[2].toLowerCase();
      const isVid = SPLIT_VIDEO_EXTS.has(extLow);
      return {
        kind: 'ext_num',
        groupKey: `ext_num::${makeGroupKey(dir, `${stem}.${extLow}`)}`,
        displayName: stem,
        partNum: n,
        partLabel: `.${mExtNum[3]}`,
        isHead: n === 1,
        formatLabel: isVid ? 'Split Video' : `Split ${extLow.toUpperCase()}`,
        innerExt: extLow,
      };
    }
  }

  // 5. Generic numeric split: <base>.001, <base>.002
  const mPlainNum = base.match(/^(.+)\.(\d{3})$/i);
  if (mPlainNum) {
    const n = parseInt(mPlainNum[2], 10);
    if (n >= 1 && n <= 999) {
      const stem = mPlainNum[1].trim();
      return {
        kind: 'plain_num',
        groupKey: `plain_num::${makeGroupKey(dir, stem)}`,
        displayName: stem,
        partNum: n,
        partLabel: `.${mPlainNum[2]}`,
        isHead: n === 1,
        formatLabel: 'Split Archive',
      };
    }
  }

  return null;
}

export function isSplitArchivePartName(rawName: string): boolean {
  const tok = parseSplitArchiveToken(rawName);
  return Boolean(tok && tok.kind !== 'rar_head_candidate' && tok.kind !== 'zip_head_candidate');
}

export function groupSplitArchiveItems<T>(
  items: T[],
  getName: (item: T) => string,
  getSize?: (item: T) => number | null | undefined,
): {
  groups: SplitArchiveGroup<T>[];
  itemToGroup: Map<T, SplitArchiveGroup<T>>;
  orphans: Map<T, SplitArchiveOrphanInfo>;
} {
  type Entry = { item: T; tok: ParsedSplitToken; origIdx: number };
  const activeBuckets = new Map<string, Entry[]>();
  const headCandidates = new Map<string, Entry[]>();

  items.forEach((item, origIdx) => {
    const tok = parseSplitArchiveToken(getName(item));
    if (!tok) return;
    if (tok.kind === 'rar_head_candidate' || tok.kind === 'zip_head_candidate') {
      const list = headCandidates.get(tok.groupKey) || [];
      list.push({ item, tok, origIdx });
      headCandidates.set(tok.groupKey, list);
    } else {
      const list = activeBuckets.get(tok.groupKey) || [];
      list.push({ item, tok, origIdx });
      activeBuckets.set(tok.groupKey, list);
    }
  });

  // Attach matching .rar / .zip head files ONLY when sibling split volumes (.r00+ / .z01+) exist
  for (const [key, list] of activeBuckets.entries()) {
    const heads = headCandidates.get(key);
    if (heads && heads.length > 0) {
      list.push(...heads);
    }
  }

  const groups: SplitArchiveGroup<T>[] = [];
  const itemToGroup = new Map<T, SplitArchiveGroup<T>>();
  const orphans = new Map<T, SplitArchiveOrphanInfo>();

  for (const [key, entries] of activeBuckets.entries()) {
    // Require >= 2 items to form a split-archive group
    if (entries.length < 2) {
      const only = entries[0];
      if (only && only.tok.kind !== 'rar_head_candidate' && only.tok.kind !== 'zip_head_candidate') {
        orphans.set(only.item, {
          kind: only.tok.kind,
          formatLabel: only.tok.formatLabel,
          displayName: only.tok.displayName,
          partLabel: only.tok.partLabel,
          warning: `Incomplete ${only.tok.formatLabel} (${only.tok.partLabel} only) — paste all parts or the album link.`,
        });
      }
      continue;
    }

    const firstNonHead = entries.find(
      (e) => e.tok.kind !== 'rar_head_candidate' && e.tok.kind !== 'zip_head_candidate',
    )!;
    const kind = firstNonHead.tok.kind as SplitArchiveKind;
    const formatLabel = firstNonHead.tok.formatLabel;
    const displayName = firstNonHead.tok.displayName;

    // Sort in canonical volume order
    const sorted = [...entries].sort((a, b) => a.tok.partNum - b.tok.partNum || a.origIdx - b.origIdx);

    // Validate completeness & missing gaps
    const missingLabels: string[] = [];
    if (kind === 'rar_part') {
      const nums = new Set(sorted.map((e) => e.tok.partNum));
      const maxN = Math.max(...nums);
      for (let i = 1; i <= maxN; i++) {
        if (!nums.has(i)) missingLabels.push(`part ${i}`);
      }
    } else if (kind === 'rar_old') {
      const hasHead = sorted.some((e) => e.tok.isHead);
      if (!hasHead) missingLabels.push('.rar');
      const rNums = new Set(sorted.filter((e) => !e.tok.isHead).map((e) => e.tok.partNum - 2));
      const maxR = Math.max(...rNums);
      for (let i = 0; i <= maxR; i++) {
        if (!rNums.has(i)) missingLabels.push(`.r${String(i).padStart(2, '0')}`);
      }
    } else if (kind === 'zip_split') {
      const hasHead = sorted.some((e) => e.tok.isHead);
      if (!hasHead) missingLabels.push('.zip');
      const zNums = new Set(sorted.filter((e) => !e.tok.isHead).map((e) => e.tok.partNum));
      const maxZ = Math.max(...zNums);
      for (let i = 1; i <= maxZ; i++) {
        if (!zNums.has(i)) missingLabels.push(`.z${String(i).padStart(2, '0')}`);
      }
    } else {
      // ext_num or plain_num: 001..maxN
      const nums = new Set(sorted.map((e) => e.tok.partNum));
      const maxN = Math.max(...nums);
      for (let i = 1; i <= maxN; i++) {
        if (!nums.has(i)) missingLabels.push(`.${String(i).padStart(3, '0')}`);
      }
    }

    const complete = missingLabels.length === 0;
    const warning = complete
      ? null
      : `Missing ${missingLabels.slice(0, 4).join(', ')}${missingLabels.length > 4 ? ` (+${missingLabels.length - 4} more)` : ''} — extraction will fail without all parts.`;

    let sumBytes = 0;
    let hasSize = false;
    if (getSize) {
      for (const e of sorted) {
        const sz = getSize(e.item);
        if (typeof sz === 'number' && sz > 0) {
          sumBytes += sz;
          hasSize = true;
        }
      }
    }

    const grp: SplitArchiveGroup<T> = {
      key,
      kind,
      formatLabel,
      displayName,
      items: sorted.map((e) => e.item),
      totalBytes: hasSize ? sumBytes : null,
      complete,
      missingLabels,
      warning,
    };
    groups.push(grp);
    for (const it of grp.items) {
      itemToGroup.set(it, grp);
    }
  }

  return { groups, itemToGroup, orphans };
}
