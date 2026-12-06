const paths = {
  add: "M12 4v16 M4 12h16",
  trash: "M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7m4-7v7",
  back: "M20 12H4m7-7-7 7 7 7",
  next: "M4 12h16m-7-7 7 7-7 7",
  chevronLeft: "m15 18-6-6 6-6",
  chevronRight: "m9 18 6-6-6-6",
  reload: "M20 5v6h-6 M20 11a8 8 0 1 0-2 7",
  edit: "m4 16 12-12 4 4L8 20l-5 1z M13 7l4 4",
  key: "M14 13a5 5 0 1 0-4-4l-7 7v4h4v-3h3z",
  comment: "M3 4h18v13H9l-6 4z",
  send: "m3 11 18-8-6 18-4-7z M11 14 21 3",
  expand: "M4 10V4h6 M14 4h6v6 M20 14v6h-6 M10 20H4v-6",
  shrink: "M10 4v6H4 M20 10h-6V4 M14 20v-6h6 M4 14h6v6",

  save: "M4 3h12l5 5v13H3V3z M7 3v6h9V3 M7 21v-8h10v8",
  copy: "M8 8h13v13H8z M16 5V3H3v13h2",
  check: "m4 12 5 5L20 6",
  download: "M12 3v12m-5-5 5 5 5-5 M4 16v5h16v-5",
  search: "M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  openLink:
    "M14 3h7v7 M21 3l-11 11 M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5",
  close: "m6 6 12 12 M18 6 6 18",
  signOut: "M10 4H4v16h6 M8 12h13m-5-5 5 5-5 5",
  project: "m3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5",
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  specs: "M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14",
  glossary:
    "M5 4h13a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4z M5 18a2 2 0 0 1 2-2h13 M9 8h7 M9 11.5h5",
  requests:
    "M6 6v12 M18 18V9a4 4 0 0 0-4-4h-2m3-3-3 3 3 3 M6 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M6 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M18 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
  branches:
    "M7 7v10 M7 15q11 0 11-7 M7 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M7 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M18 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
  merged:
    "M6 8v8 M6 8q0 10 10 10 M6 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M6 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M18 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
  tags: "M3 3h8l10 10-8 8L3 11z M7 7h.1",
  history: "M3 4v5h5 M3.8 8.5a8.5 8.5 0 1 1-.2 6 M12 7v5l3.5 2",
  issues: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v6m0 3h.1",
  todos: "M3 4h18v16H3z M7 12l3 3 7-7",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2.2-2.5 4.5 M12 16.8h.1",
  inbox:
    "M4.5 4.5h15a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z M4 6l8 6 8-6",
  palette:
    "M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.2-2.5H18A4 4 0 0 0 22 11a10 10 0 0 0-10-8Z M7 11h.1M10 7.5h.1M15 7.5h.1M18 11h.1",
  settings: "M3 6h6m4 0h8M3 12h12m4 0h2M3 18h4m4 0h10 M9 3v6m6 0v6m-8 0v6",
  menu: "M3 4h18v16H3z M9 4v16",
  hamburger: "M4 6h16 M4 12h16 M4 18h16",
  file: "M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8m-8 4h6",
  code: "m8 7-5 5 5 5m8-10 5 5-5 5",
  flow: "M3 4h6v5H3z M15 15h6v5h-6z M6 9v8h9",
  screen: "M3 4h18v13H3z M8 21h8m-4-4v4",
  user: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21v-2a8 6 0 0 1 16 0v2",
  shield: "M12 3l8 3v6q0 5-8 9-8-4-8-9V6z M8 12l3 3 5-6",
  analytics:
    "M5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0 M14 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0 M14 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0 M9.6 10.6 14.4 7.4 M9.6 13.4 14.4 16.6",
  print:
    "M6 9V3h12v6 M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2 M6 14h12v7H6z",
  image: "M4 5h16v14H4z M9 10a1.5 1.5 0 1 0 0-.1 M5 17l5-5 4 4 2-2 3 3",
  lock: "M6 11h12v9H6z M8 11V7a4 4 0 0 1 8 0v4",
  board: "M3 4h5v16H3z M10 4h4v11h-4z M16 4h5v14h-5z",
  decisions: "M12 3l8 3v6q0 5-8 9-8-4-8-9V6z M9 12l2 2 4-4",
  milestones: "M5 3v18 M5 4h11l-2.5 4.5L16 13H5",
  minutes: "M5 4h14v16H5z M9 8h6 M9 12h6 M9 16h4",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  mcp: "M12 2a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3 M12 5v3 M7 8h10a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 17 20H7a2.5 2.5 0 0 1-2.5-2.5v-7A2.5 2.5 0 0 1 7 8z M2 14h2.5 M19.5 14h2.5 M9.5 12v1.3 M14.5 12v1.3 M9.5 16.8h5",
  globe:
    "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M3.6 9h16.8 M3.6 15h16.8 M12 3a13.5 13.5 0 0 0 0 18 M12 3a13.5 13.5 0 0 1 0 18",
  eye: "M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  link: "M10 13a5 5 0 0 0 7.1 0l2.1-2.1a5 5 0 0 0-7.1-7.1L10.9 5 M14 11a5 5 0 0 0-7.1 0l-2.1 2.1a5 5 0 0 0 7.1 7.1L13.1 19",
  more: "M6 12a1.2 1.2 0 1 0 0 .01 M12 12a1.2 1.2 0 1 0 0 .01 M18 12a1.2 1.2 0 1 0 0 .01",
  pin: "M12 17v5 M9 10.8V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4.8l2 2.2v1.5H7V13l2-2.2z M8 5h8",
  panelRight: "M3 4h18v16H3z M15 4v16",
  commit: "M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6 M3 12h6 M15 12h6",
};
export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="ui-icon"
      data-icon={name}
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
    >
      <path d={paths[name]} />
    </svg>
  );
}
