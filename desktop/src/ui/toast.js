let t = null;
export function toast(msg) {
  const e = document.getElementById('toast');
  e.textContent = msg;
  e.classList.add('on');
  clearTimeout(t);
  t = setTimeout(function () { e.classList.remove('on'); }, 2200);
}
