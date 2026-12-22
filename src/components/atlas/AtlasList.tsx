import React from 'react';
import { eraName, eraOf, kindName, pick, whenOf, type AtlasStory, type Lang, type TimeScale } from '@/lib/atlas/model';
import type { AtlasCopy } from './copy';

type Props = {
  list: readonly AtlasStory[];
  scale: TimeScale;
  selected: string | null;
  onSelect: (id: string) => void;
  categoryName: (id: string) => string;
  copy: AtlasCopy;
  lang: Lang;
};

/**
 * The map as a table: the same stories under the same filters, in time
 * order. Everything the map shows by position, this says in words. On a
 * phone each row stacks (atlas.css); the roles are spelled out because a
 * table drawn as blocks otherwise stops being one to a screen reader.
 */
const AtlasList: React.FC<Props> = ({ list, scale, selected, onSelect, categoryName, copy, lang }) => {
  const rows: React.ReactNode[] = [];
  let lastEra: string | null = null;
  for (const s of list) {
    const era = eraOf(s, scale);
    if (era !== lastEra) {
      lastEra = era;
      rows.push(<tr key={`era:${era}`} role="row" className="at-era-row"><td role="cell" colSpan={5}>{eraName(era, scale, lang)}</td></tr>);
    }
    rows.push(
      <tr key={s.id} role="row" className={selected === s.id ? 'at-sel' : undefined}>
        <td role="cell">{whenOf(s, lang)}</td>
        <td role="cell"><button type="button" className="at-lv-title" data-back={s.id} onClick={() => onSelect(s.id)}>{pick(s.title, lang)}</button></td>
        <td role="cell">{pick(s.place, lang)}</td>
        <td role="cell">{kindName(s.kind, lang)}</td>
        <td role="cell">{categoryName(s.categoryId)}</td>
      </tr>
    );
  }
  return (
    <div className="at-list-wrap">
      <table className="at-lv" role="table">
        <caption>{copy.listCaption}</caption>
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">{copy.colWhen}</th>
            <th role="columnheader" scope="col">{copy.colStory}</th>
            <th role="columnheader" scope="col">{copy.colPlace}</th>
            <th role="columnheader" scope="col">{copy.colFormat}</th>
            <th role="columnheader" scope="col">{copy.colTheme}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.length ? rows : <tr role="row"><td role="cell" colSpan={5}>{copy.noMatch}</td></tr>}
        </tbody>
      </table>
    </div>
  );
};

export default AtlasList;
