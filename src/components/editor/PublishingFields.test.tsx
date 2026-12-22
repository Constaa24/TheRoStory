import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PublishingFields } from './PublishingFields';
import { toLocalInput, type CheckItem } from './story-form';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the Publishing block', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const checklist: CheckItem[] = [
    { label: 'A title in English', done: true },
    { label: 'A cover picture', done: false },
  ];

  /** The block with its own state, as an editor holds it. */
  const Editor: React.FC<{ isAdmin: boolean; at?: string }> = ({ isAdmin, at = '' }) => {
    const [form, setForm] = useState({ published: false, publishAt: at });
    return (
      <>
        <PublishingFields language="en" isAdmin={isAdmin} {...form} onChange={setForm} checklist={checklist} />
        <output>{JSON.stringify(form)}</output>
      </>
    );
  };
  const state = () => JSON.parse(container.querySelector('output')!.textContent!) as { published: boolean; publishAt: string };
  const radio = (value: string) => container.querySelector<HTMLInputElement>(`input[name="publish-status"][value="${value}"]`)!;
  const time = () => container.querySelector<HTMLInputElement>('input[type="datetime-local"]');

  it('"Scheduled" proposes tomorrow at nine, and "Published" or "Draft" drops the time', () => {
    act(() => root.render(<Editor isAdmin />));
    expect(radio('draft').checked).toBe(true);
    expect(time()).toBeNull();

    act(() => radio('scheduled').click());
    const nine = new Date();
    nine.setDate(nine.getDate() + 1);
    nine.setHours(9, 0, 0, 0);
    expect(state()).toEqual({ published: false, publishAt: toLocalInput(nine.toISOString()) });
    expect(time()!.value).toBe(toLocalInput(nine.toISOString()));
    expect(container.textContent).toContain('A draft until then.');

    act(() => radio('published').click());
    expect(state()).toEqual({ published: true, publishAt: '' });
    expect(container.textContent).toContain('Readers can see it.');

    act(() => radio('draft').click());
    expect(state()).toEqual({ published: false, publishAt: '' });
  });

  it('says so at once when the time has passed, and ties it to the field', () => {
    act(() => root.render(<Editor isAdmin at={toLocalInput(new Date(Date.now() - 3_600_000).toISOString())} />));
    expect(time()!.getAttribute('aria-invalid')).toBe('true');
    const error = [...container.querySelectorAll('p')].find((p) => p.textContent?.startsWith('That time has passed.'))!;
    expect(time()!.getAttribute('aria-describedby')!.split(' ')).toContain(error.id);
  });

  it('a writer sees where the story stands, and no controls', () => {
    act(() => root.render(<Editor isAdmin={false} />));
    expect(container.querySelector('input')).toBeNull();
    expect(container.textContent).toContain('A draft. An editor publishes it.');
  });

  it('the list says what is there and what is missing, to screen readers too', () => {
    act(() => root.render(<Editor isAdmin />));
    const items = [...container.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['A title in English (done)', 'A cover picture (missing)']);
  });
});
