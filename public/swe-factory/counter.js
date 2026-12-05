const output = document.querySelector('#count');
let count = 0n;
document.querySelector('#add').addEventListener('click', () => {
  count += 1n;
  output.value = count.toString();
});
