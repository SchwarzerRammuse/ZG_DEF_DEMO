import fs from 'node:fs';
const j = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const counts = {};
const named = [];
for (const el of j.elements) {
  if (el.type !== 'way' && el.type !== 'relation' && el.type !== 'node') continue;
  if (!el.tags) continue;
  const t = el.tags;
  const kind = t.highway ? 'road:' + t.highway : t.building ? 'building' : t.waterway ? 'waterway:' + t.waterway : t.natural ? 'natural:' + t.natural : t.leisure ? 'leisure:' + t.leisure : t.landuse ? 'landuse:' + t.landuse : t.railway ? 'railway:' + t.railway : t.tourism ? 'tourism:' + t.tourism : t.historic ? 'historic:' + t.historic : t.amenity ? 'amenity:' + t.amenity : t.place ? 'place:' + t.place : t.office ? 'office:' + t.office : 'other';
  counts[kind] = (counts[kind] || 0) + 1;
  const isPoi = t.tourism || t.historic || t.leisure || t.amenity || t.place || t.office || t.natural === 'peak' || t.waterway || t.landuse === 'park';
  if (t.name && isPoi && !/^(住宅|小区)/.test(t.name)) {
    let lat = el.lat, lon = el.lon;
    if (el.type === 'way' && el.geometry) { lat = el.geometry[0].lat; lon = el.geometry[0].lon; }
    if (el.type === 'way' && el.bounds) { lat = (el.bounds.minlat + el.bounds.maxlat) / 2; lon = (el.bounds.minlon + el.bounds.maxlon) / 2; }
    if (el.type === 'relation' && el.center) { lat = el.center.lat; lon = el.center.lon; }
    named.push({ kind, name: t.name, lat: lat?.toFixed(5), lon: lon?.toFixed(5), tags: t });
  }
}
console.log('COUNTS', JSON.stringify(counts, null, 1));
console.log('NAMED POIs:', named.length);
const keys = ['恐龙', '灯', '井', '盐', '博物', '公园', '寺', '塔', '广场', '大学', '学院', '体育', '湖', '河', '桥', '宫', '祠', '会馆', '街', '方特', '燊', '彩', '南湖', '龙湖'];
for (const n of named) {
  if (keys.some((k) => n.name.includes(k))) {
    console.log(`${n.kind} | ${n.name} | ${n.lat},${n.lon} | ${JSON.stringify(n.tags).slice(0, 180)}`);
  }
}