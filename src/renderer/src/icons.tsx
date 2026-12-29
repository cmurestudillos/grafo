/** Iconos propios, trazados sobre una cuadrícula de 24 px. */
import type { ReactNode } from 'react';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  );
}

export function LogoMark() {
  return (
    <svg className="logo" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M13 34 23 13 36 27Z" />
      <circle cx="13" cy="34" r="5" />
      <circle cx="23" cy="13" r="6.5" />
      <circle cx="36" cy="27" r="4" />
    </svg>
  );
}

export function FolderIcon() {
  return (
    <Icon>
      <path d="M3.5 18V6.5h6l2 2.5h9v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18Z" />
    </Icon>
  );
}

export function NewVaultIcon() {
  return (
    <Icon>
      <path d="M6 3.5h12v17H6zM9.5 3.5v17M14 9v6M11.8 12h4.4" />
    </Icon>
  );
}

export function CloseIcon() {
  return (
    <Icon>
      <path d="m7 7 10 10M17 7 7 17" />
    </Icon>
  );
}

export function MenuIcon() {
  return (
    <Icon>
      <path d="M5 7.5h14M5 12h14M5 16.5h14" />
    </Icon>
  );
}

export function PlusIcon() {
  return (
    <Icon>
      <path d="M12 6v12M6 12h12" />
    </Icon>
  );
}

export function MinusIcon() {
  return (
    <Icon>
      <path d="M6 12h12" />
    </Icon>
  );
}

export function FitIcon() {
  return (
    <Icon>
      <path d="M4 9V4.5h4.5M15.5 4.5H20V9M20 15v4.5h-4.5M8.5 19.5H4V15" />
    </Icon>
  );
}

export function SlidersIcon() {
  return (
    <Icon>
      <path d="M4 8h9M17 8h3M4 16h3M11 16h9M13 6v4h4V6zM7 14v4h4v-4z" />
    </Icon>
  );
}

export function GraphIcon() {
  return (
    <Icon>
      <path d="M8 16.5 11 8.5M13.8 7.7l3 4.6M9 17.6l7-2.8M4.5 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M9.5 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M15.5 14a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0" />
    </Icon>
  );
}

export function CalendarIcon() {
  return (
    <Icon>
      <path d="M4.5 6h15v13.5h-15zM4.5 10.5h15M8.5 3.5V8M15.5 3.5V8" />
    </Icon>
  );
}

export function TagIcon() {
  return (
    <Icon>
      <path d="M4 4.5h7.5l8 8-7.5 7.5-8-8zM8 8.5h.01" />
    </Icon>
  );
}

export function BookmarkIcon() {
  return (
    <Icon>
      <path d="M6.5 4h11v16L12 15.5 6.5 20z" />
    </Icon>
  );
}

export function OpenIcon() {
  return (
    <Icon>
      <path d="M9 6h9v9M18 6 7 17" />
    </Icon>
  );
}

export function CanvasIcon() {
  return (
    <Icon>
      <path d="M3.5 5h8v6h-8zM13.5 14h7v5.5h-7zM7.5 11v6h6" />
    </Icon>
  );
}

export function CardIcon() {
  return (
    <Icon>
      <path d="M4 5.5h16v13H4zM8 10h8M8 14h5" />
    </Icon>
  );
}

export function WebIcon() {
  return (
    <Icon>
      <path d="M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16M4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16" />
    </Icon>
  );
}

export function GroupIcon() {
  return (
    <Icon>
      <path d="M4 8V4.5h3.5M11 4.5h2M16.5 4.5H20V8M20 11v2M20 16v3.5h-3.5M13 19.5h-2M7.5 19.5H4V16M4 13v-2" />
    </Icon>
  );
}

export function UndoIcon() {
  return (
    <Icon>
      <path d="M9 5 4.5 9.5 9 14M5 9.5h9a5 5 0 0 1 0 10h-3" />
    </Icon>
  );
}

export function RedoIcon() {
  return (
    <Icon>
      <path d="M15 5l4.5 4.5L15 14M19 9.5h-9a5 5 0 0 0 0 10h3" />
    </Icon>
  );
}

export function CopyIcon() {
  return (
    <Icon>
      <path d="M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4" />
    </Icon>
  );
}

export function TrashIcon() {
  return (
    <Icon>
      <path d="M5 7h14M9.5 7V4.5h5V7M7 7l1 12.5h8L17 7M10.5 10.5v5.5M13.5 10.5v5.5" />
    </Icon>
  );
}

export function EditIcon() {
  return (
    <Icon>
      <path d="M5 19l1-4L16.5 4.5l3 3L9 18zM14 7l3 3" />
    </Icon>
  );
}

export function ConnectIcon() {
  return (
    <Icon>
      <path d="M4 9h5v6H4zM15 9h5v6h-5zM9 12h6" />
    </Icon>
  );
}

export function BackIcon() {
  return (
    <Icon>
      <path d="M19 12H5.5M11 6l-6 6 6 6" />
    </Icon>
  );
}

export function ForwardIcon() {
  return (
    <Icon>
      <path d="M5 12h13.5M13 6l6 6-6 6" />
    </Icon>
  );
}

export function NewNoteIcon() {
  return (
    <Icon>
      <path d="M13.5 3.5H6v17h12V8zM13.5 3.5V8H18M12 11v6M9 14h6" />
    </Icon>
  );
}

export function NewFolderIcon() {
  return (
    <Icon>
      <path d="M3.5 18V6.5h6l2 2.5h9v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18ZM12 11.5v5M9.5 14h5" />
    </Icon>
  );
}

export function RebuildIcon() {
  return (
    <Icon>
      <path d="M18.5 9A7.2 7.2 0 0 0 5.6 8.4M5.5 15a7.2 7.2 0 0 0 12.9.6M18.8 4.8V9h-4.2M5.2 19.2V15h4.2" />
    </Icon>
  );
}

export function SearchIcon() {
  return (
    <Icon>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </Icon>
  );
}

export function FilesIcon() {
  return (
    <Icon>
      <path d="M5 5.5h14M8.5 12H19M8.5 18.5H19M5 5.5v13" />
    </Icon>
  );
}

export function LinksIcon() {
  return (
    <Icon>
      <path d="M5.5 6.5h6M5.5 12h4M5.5 17.5h6M12.5 12h6M15.5 9l3 3-3 3" />
    </Icon>
  );
}

export function ChevronIcon() {
  return (
    <Icon>
      <path d="m9.5 7 5 5-5 5" />
    </Icon>
  );
}

export function PluginIcon() {
  return (
    <Icon>
      <path d="M9 4v4M15 4v4M7 8h10v4a5 5 0 0 1-10 0zM12 17v3" />
    </Icon>
  );
}
