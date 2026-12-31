# Enter and Escape without a form (#4893)

- A table row or a panel inside another form cannot be a `<form>`, so Enter there does nothing or
  submits the wrong form. Put `onKeyDown={fieldKeys}` on the element around the fields and mark the
  buttons `data-enter` / `data-escape`; the key presses the button, so its `disabled` rule holds too.
- A second look at `method: 'DELETE'` handlers found four without a question although an earlier scan
  called the list complete: read what the button removes, not only its colour.
