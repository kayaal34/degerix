"use strict";

(() => {
  const canvas = document.querySelector("#parcelDrawing");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // TKGM Mudanya / Ömerbey 1503 ada, 17 parsel. Koordinatlar çizim için
  // yerel ölçeğe dönüştürülür, parsel sınırı korunur.
  const ring = [
    [28.8966,40.3691],[28.89604,40.36943],[28.89562,40.36968],[28.89492,40.37008],
    [28.89481,40.37015],[28.89445,40.37036],[28.89435,40.37026],[28.8944,40.37026],
    [28.89446,40.37024],[28.89488,40.37],[28.89527,40.36976],[28.89565,40.36955],
    [28.89595,40.36937],[28.89601,40.36934],[28.89631,40.36916],[28.89644,40.36906],
    [28.89649,40.36903],[28.89652,40.36901],[28.89711,40.36871],[28.89716,40.36867],
    [28.89737,40.36855],[28.89748,40.36849],[28.89762,40.3684],[28.89777,40.3683],
    [28.89821,40.36805],[28.89828,40.36817],[28.8977,40.3685],[28.89758,40.36857],
    [28.89722,40.36879],[28.8966,40.3691],
  ];
  const scale = 105000;
  const longitudeScale = Math.cos(40.369 * Math.PI / 180);
  const points = ring.map(([lng, lat]) => [
    canvas.width / 2 + (lng - 28.896315) * longitudeScale * scale,
    canvas.height / 2 + (40.369205 - lat) * scale,
  ]);
  const path = new Path2D();
  path.moveTo(...points[0]);
  for (const point of points.slice(1)) path.lineTo(...point);
  path.closePath();
  const length = points.slice(1).reduce((total, point, i) =>
    total + Math.hypot(point[0] - points[i][0], point[1] - points[i][1]), 0);

  function render(progress) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "rgba(191, 231, 193, .20)";
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 7]);
    ctx.beginPath();
    ctx.moveTo(48, canvas.height / 2);
    ctx.lineTo(canvas.width - 48, canvas.height / 2);
    ctx.moveTo(canvas.width / 2, 24);
    ctx.lineTo(canvas.width / 2, canvas.height - 24);
    ctx.stroke();

    ctx.fillStyle = "rgba(201, 240, 172," + (0.25 * progress) + ")";
    ctx.fill(path);
    ctx.strokeStyle = "#ddfbad";
    ctx.lineWidth = 3;
    ctx.setLineDash([length]);
    ctx.lineDashOffset = length * (1 - progress);
    ctx.stroke(path);
    ctx.setLineDash([]);
  }

  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (motion.matches) {
    render(1);
    return;
  }
  let start;
  function animate(now) {
    start ??= now;
    const time = Math.max(0, Math.min(1, (now - start - 170) / 880));
    render(1 - (1 - time) ** 2);
    if (time < 1 && !motion.matches) requestAnimationFrame(animate);
    else render(1);
  }
  const play = () => requestAnimationFrame(animate);
  if (document.documentElement.dataset.siteOpening === "loading") {
    document.addEventListener("degerix:opening-ready", play, { once: true });
  } else {
    play();
  }
})();
