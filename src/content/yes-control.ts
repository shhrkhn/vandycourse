export function activateYesControl(control: HTMLElement | null | undefined): void {
  if (!control) return;

  const link = control.closest<HTMLAnchorElement>('a[href]');
  if (link?.protocol !== 'javascript:') {
    control.click();
    return;
  }

  // Legacy YES links use JavaScript URLs as placeholders for their click handlers.
  // Deliver the click to YES without asking Chrome to navigate to the script URL.
  const click = new MouseEvent('click', { bubbles: true, cancelable: true, view: window });
  click.preventDefault();
  control.dispatchEvent(click);
}

