export const maintenanceBandCss = `
  .maintenance-band {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    column-gap: 16px;
    padding: 4px 16px;
    background: var(--foreground);
    color: var(--background);
    font: 700 var(--text-note) / 1.6 var(--font-head);
  }
  .maintenance-band p {
    margin: 0;
  }
  .maintenance-band a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: inherit;
  }
`.trim()
