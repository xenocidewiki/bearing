const icons={
  connections:'M3 7h5v6H3zM13 2h5v5h-5zM13 13h5v5h-5zM8 10h2.5M13 4.5h-2.5v11H13',
  rail:'M3 2.75h14q1 0 1 1v12.5q0 1-1 1H3q-1 0-1-1V3.75q0-1 1-1M7.5 3v14',
  inbox:'M2 11l3-7h10l3 7v5H2zM2 11h5l1 2h4l1-2h5',week:'M4 4.5h12q1 0 1 1V16q0 1-1 1H4q-1 0-1-1V5.5q0-1 1-1M6.5 3v3m7-3v3M3 8.5h14M6.5 12h3',
  followups:'M3 6h13m-4-4 4 4-4 4M17 14H4m4 4-4-4 4-4',
  projects:'M2 4h6l2 2h8v10H2zM2.5 8h15',overview:'M3 3h14v14H3zM3 8h14M9 8v9',
  timeline:'M3 4v13M6 5h7M9 10h8M6 15h5',board:'M3 4h3v12H3zM8.5 4h3v7h-3zM14 4h3v10h-3z',
  table:'M2 3h16v14H2zM2 8h16M2 12.5h16M7 3v14M12.5 3v14',compare:'M2 3h16v14H2zM12 3v14M4.5 7h5M4.5 10h3',
  capture:'M5 4h-1a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-5M7 10l8-8 3 3-8 8-4 1zM13 4l3 3',back:'M16 10H4m6-6-6 6 6 6',
  switch:'m6 8 4-4 4 4M6 12l4 4 4-4',add:'M4 10h12m-6-6v12',
  sun:'M14 10a4 4 0 1 0-8 0 4 4 0 1 0 8 0M10 1v2m0 14v2M1 10h2m14 0h2M3.64 3.64l1.42 1.42m9.88 9.88 1.42 1.42M3.64 16.36l1.42-1.42m9.88-9.88 1.42-1.42',
  moon:'M17.5 12a7.9 7.9 0 0 1-10-10A8 8 0 1 0 17.5 12z',
  help:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M7.9 7a2.25 2.25 0 1 1 3.6 2.1c-1.3.95-1.5 1.15-1.5 2.3M10 14.3v.1',
};
export const icon=(key:keyof typeof icons)=>`<svg viewBox="0 0 20 20" width="17" height="17" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.45" fill="none" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
export const logo=`<svg viewBox="0 0 25 24" width="24" height="23" fill="currentColor" aria-hidden="true"><path d="M1 19 9 4h4L5 19z" opacity=".5"/><path d="M7 19 15 4h4l-8 15z"/><path d="m13 19 5-9 5 9z" opacity=".8"/></svg>`;
