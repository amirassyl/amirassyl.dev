const artwork = document.querySelector('main img');
const button = document.querySelector('button');
const preference = matchMedia('(prefers-reduced-motion: reduce)');
let playing = !preference.matches;

function updateFlight() {
  artwork.src = playing ? './flight.webp' : './still.png';
  button.textContent = playing ? 'Pause flight' : 'Play flight';
}

button.hidden = false;
button.addEventListener('click', () => {
  playing = !playing;
  updateFlight();
});
preference.addEventListener('change', () => {
  playing = !preference.matches;
  updateFlight();
});
updateFlight();
