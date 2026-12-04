export const maintenanceBandCss = `
  .maintenance-band {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    column-gap: 16px;
    padding: 4px 16px;
    background: var(--block-yellow);
    color: var(--foreground);
    font-size: 14px;
    line-height: 1.6;
  }
  .maintenance-band p {
    margin: 0;
  }
  .maintenance-band a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--foreground);
  }
`.trim()
