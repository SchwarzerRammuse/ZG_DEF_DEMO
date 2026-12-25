// A7-2 / R27 P2-4：独立分发（单文件 HTML / dist）内嵌归属声明的完整尾部。
// DATA_LICENSE.md 是完整来源清单；这里把第三方来源名称、DATA_LICENSE.md 指针与许可链接写入 meta.attribution，
// 保证脱离仓库单独分发数据/页面时仍满足 ODbL 1.0 与 CC BY 4.0 的署名要求。
export const FULL_ATTR_TAIL = '完整第三方来源与许可链接见 DATA_LICENSE.md（ODbL 1.0: https://opendatacommons.org/licenses/odbl/1-0/；Overture attribution: https://docs.overturemaps.org/attribution/；CC BY 4.0: https://creativecommons.org/licenses/by/4.0/）；Overture 第三方来源：© OpenStreetMap contributors (ODbL 1.0)、Esri Community Maps contributors (CC BY 4.0)、Microsoft Global ML Building Footprints (ODbL 1.0)、Google Open Buildings (CC BY 4.0)、USGS 3D Elevation Program、East Asian buildings vector data 2023 (CC BY 4.0; https://doi.org/10.5281/zenodo.8174931)、BTN 2024 ign.es (CC BY 4.0)、Open Government Licence – Vancouver；高度源：CMAB v2 (https://doi.org/10.6084/m9.figshare.27992417.v2)、CBMF v2 (https://doi.org/10.5281/zenodo.18595960)';
export function ensureFullAttr(meta) {
  if (!meta) return;
  const cur = String(meta.attribution || '');
  if (!cur.includes('DATA_LICENSE.md')) meta.attribution = (cur ? cur + '; ' : '') + FULL_ATTR_TAIL;
}