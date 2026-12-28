import React from 'react';

export function SearchBar({ inputRef, value, onChange, onClose, matched, total, shortcutLabel }) {
  const hasQuery = value.trim().length > 0;

  const handleKeyDown = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (value) onChange('');
      else onClose();
    }
  };

  return (
    <div className="search-bar" role="search">
      <svg className="search-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          fill="currentColor"
          d="M10.68 11.74a6 6 0 0 1-7.922-8.982 6 6 0 0 1 8.982 7.922l3.04 3.04a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215ZM11.5 7a4.499 4.499 0 1 0-8.997 0A4.499 4.499 0 0 0 11.5 7Z"
        />
      </svg>
      <input
        ref={inputRef}
        id="prSearch"
        type="text"
        className="search-input"
        placeholder="Filter by title, @author, #number, repo…"
        aria-label="Filter PRs by title, author, number, or repository"
        spellCheck={false}
        autoComplete="off"
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
      />
      {hasQuery && total > 0 && (
        <span className="search-count" aria-live="polite">
          {matched} / {total}
        </span>
      )}
      {!hasQuery && shortcutLabel && <kbd className="search-kbd">{shortcutLabel}</kbd>}
      <button
        type="button"
        className="search-clear"
        aria-label={value ? 'Clear search' : 'Close search'}
        data-tip={value ? 'Clear (Esc)' : 'Close (Esc)'}
        onClick={() => {
          if (value) {
            onChange('');
            inputRef.current?.focus();
          } else {
            onClose();
          }
        }}
      >
        ×
      </button>
    </div>
  );
}
