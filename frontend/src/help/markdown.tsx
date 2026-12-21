import { Fragment, type ReactNode } from 'react';

function safeUrl(url: string): boolean {
  return /^(https?:\/\/|\/(?!\/)|\.\/|\.\.\/|#)/i.test(url);
}

function inline(text: string): ReactNode[] {
  const result: ReactNode[] = [];
  const pattern = /(!?)\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g;
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index;
    result.push(text.slice(end, index));
    if (match[2] && safeUrl(match[3])) {
      result.push(match[1]
        ? <img key={index} src={match[3]} alt={match[2]} />
        : <a key={index} href={match[3]}>{match[2]}</a>);
    } else if (match[4]) {
      result.push(<strong key={index}>{match[4]}</strong>);
    } else if (match[5]) {
      result.push(<code key={index}>{match[5]}</code>);
    } else {
      result.push(match[0]);
    }
    end = index + match[0].length;
  }
  result.push(text.slice(end));
  return result;
}

const heading = /^(#{1,3})\s+(.+)$/;
const unordered = /^[-*]\s+(.+)$/;
const ordered = /^\d+\.\s+(.+)$/;

export function Markdown({ source }: { source: string }) {
  const lines = source.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) { index++; continue; }
    const title = line.match(heading);
    if (title) {
      const content = inline(title[2]);
      blocks.push(title[1].length === 1 ? <h2 key={index}>{content}</h2>
        : title[1].length === 2 ? <h3 key={index}>{content}</h3>
          : <h4 key={index}>{content}</h4>);
      index++;
      continue;
    }
    const listPattern = unordered.test(line) ? unordered : ordered.test(line) ? ordered : null;
    if (listPattern) {
      const start = index;
      const items: ReactNode[] = [];
      while (index < lines.length) {
        const item = lines[index].trim().match(listPattern);
        if (!item) break;
        items.push(<li key={index}>{inline(item[1])}</li>);
        index++;
      }
      blocks.push(listPattern === ordered ? <ol key={start}>{items}</ol> : <ul key={start}>{items}</ul>);
      continue;
    }
    const start = index;
    const paragraph: string[] = [];
    while (index < lines.length) {
      const part = lines[index].trim();
      if (!part || heading.test(part) || unordered.test(part) || ordered.test(part)) break;
      paragraph.push(part);
      index++;
    }
    blocks.push(<p key={start}>{inline(paragraph.join(' '))}</p>);
  }
  return <>{blocks.map((block, i) => <Fragment key={i}>{block}</Fragment>)}</>;
}
