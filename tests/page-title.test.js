import { describe, expect, it } from 'vitest';
import { bookPageTitle } from '../src/lib/pageTitle';

describe('bookPageTitle', () => {
  it('joins title, author and site name', () => {
    expect(bookPageTitle({ title: 'Абай жолы', author: 'М. Әуезов' })).toBe('Абай жолы — М. Әуезов | NIS Kitap');
  });
  it('skips a missing author', () => {
    expect(bookPageTitle({ title: 'Абай жолы', author: ' ' })).toBe('Абай жолы | NIS Kitap');
  });
  it('falls back to the site name', () => {
    expect(bookPageTitle(null)).toBe('NIS Kitap');
  });
});
