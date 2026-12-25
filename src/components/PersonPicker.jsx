import { useEffect, useId, useState } from 'react';
import { findName } from '../services/roster';

// A searchable dropdown of roster names. Like the select it replaces, it reports the person's id.
function PersonPicker({
  className,
  label,
  describedBy,
  roster,
  value,
  onChange,
}) {
  const listId = useId();
  const optionId = (id) => `${listId}-${id}`;
  // query is null while the input shows the chosen name.
  const [query, setQuery] = useState(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const text = query ?? findName(roster, value) ?? '';
  const needle = (query ?? '').trim().toLowerCase();
  const matches = roster.filter(({ name }) =>
    name.toLowerCase().includes(needle)
  );
  const activeId = open ? matches[active]?.id : undefined;

  // Keeps the option the arrow keys point at visible in the scrolled list.
  useEffect(() => {
    if (activeId !== undefined) {
      document
        .getElementById(`${listId}-${activeId}`)
        ?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeId, listId]);

  const openList = () => {
    setOpen(true);
    setActive(0);
  };
  const close = () => {
    setOpen(false);
    setQuery(null);
  };
  const choose = (id) => {
    onChange(id);
    close();
  };

  const handleChange = (e) => {
    setQuery(e.target.value);
    openList();
    if (e.target.value === '') onChange('');
  };

  const handleKeyDown = (e) => {
    // A Chinese IME uses Enter to confirm its composition, not to pick a name.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return openList();
      if (matches.length > 0) {
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActive((active + step + matches.length) % matches.length);
      }
    } else if (e.key === 'Enter') {
      // Enter must not submit the schedule form from inside a picker.
      e.preventDefault();
      if (activeId !== undefined) choose(activeId);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      close();
    }
  };

  return (
    <div className="person-picker">
      <input
        type="text"
        role="combobox"
        className={className}
        aria-label={label}
        aria-describedby={describedBy}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          activeId === undefined ? undefined : optionId(activeId)
        }
        autoComplete="off"
        spellCheck={false}
        placeholder={label}
        value={text}
        onChange={handleChange}
        onClick={openList}
        onKeyDown={handleKeyDown}
        onBlur={close}
      />
      {open && matches.length === 0 && (
        <p className="person-picker-list person-picker-empty">
          No matching name
        </p>
      )}
      <ul
        id={listId}
        role="listbox"
        className="person-picker-list"
        hidden={!open}
        // Keeps focus in the input while an option is clicked.
        onMouseDown={(e) => e.preventDefault()}
      >
        {matches.map(({ id, name }, index) => (
          <li
            key={id}
            id={optionId(id)}
            role="option"
            aria-selected={id === value}
            className={index === active ? 'is-active' : undefined}
            onMouseEnter={() => setActive(index)}
            onMouseDown={() => choose(id)}
          >
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default PersonPicker;
