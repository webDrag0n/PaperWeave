export function icon(name, className = '') {
  return `<i class="ri-${name} remix-icon${className ? ' ' + className : ''}" aria-hidden="true"></i>`;
}
