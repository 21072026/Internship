import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// <Input label> and <Select label> used to build their DOM id from the label
// text, so two "Commission" fields on one page shared an id and the second
// label focused the first field. The id is React's own unless the caller sets one.
for (const file of ['src/components/ui/Input.tsx', 'src/components/ui/Select.tsx']) {
  test(`${file} never derives its id from the label`, () => {
    const src = readFileSync(file, 'utf8');
    expect(src).toContain('useFieldIds(');
    expect(src).not.toMatch(/label\?*\.toLowerCase\(\)/);
  });
}

test('the shared field ids are React\'s own', () => {
  const src = readFileSync('src/components/ui/Field.tsx', 'utf8');
  expect(src).toContain('fieldId: id || (label ? autoId : undefined)');
  expect(src).toContain('const autoId = useId()');
  expect(src).not.toMatch(/label\?*\.toLowerCase\(\)/);
});
