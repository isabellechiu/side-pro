// 電容印章 v1 — 長輩電子簽章用實體印章
// 單位：mm。底面 z=0 為蓋印面。
// 四個不對稱凹槽座標（與 index.html 預設印章指紋一致）：
//   A ( 1.5, 11.8)  B (-11.6, 8.8)  C (-5.2,-10.1)  D (11.6,-12.1)

$fn = 96;

pts = [[1.5, 11.8], [-11.6, 8.8], [-5.2, -10.1], [11.6, -12.1]];

base_w      = 40;    // 底座 40 x 40 mm
base_r      = 5;     // 底座圓角
height      = 54;    // 總高
grip_d      = 44;    // 握把最大直徑

socket_d    = 6.2;   // 導電觸點凹槽直徑
socket_depth= 2.5;   // 凹槽深度
chan_w      = 5.0;   // 銅箔膠帶槽寬
chan_depth  = 0.8;   // 銅箔膠帶槽深

// 外型剖面 [z, 直徑]：底座往上收成頸部，再鼓成握把，頂部圓潤
profile = [
  [ 0.0, 40.0],
  [ 9.0, 40.0],
  [16.0, 33.0],
  [22.0, 36.0],
  [30.0, 42.0],
  [38.0, 44.0],
  [46.0, 43.0],
  [51.0, 39.0],
  [53.2, 34.0],
  [54.0, 29.0]
];

function radius_at(z) =
  let (i = search_seg(z, 0))
  let (z0 = profile[i][0], z1 = profile[i+1][0])
  let (d0 = profile[i][1], d1 = profile[i+1][1])
  (d0 + (d1 - d0) * (z - z0) / (z1 - z0)) / 2;

function search_seg(z, i) =
  (i >= len(profile) - 2) ? len(profile) - 2 :
  (z <= profile[i+1][0] ? i : search_seg(z, i + 1));

module rounded_square_2d(w, r) {
  offset(r = r) square([w - 2*r, w - 2*r], center = true);
}

// 由方形底座平滑過渡到圓形握把：底層方形與圓形剖面的疊合
module body() {
  union() {
    // 圓形旋轉體
    rotate_extrude() polygon(concat([[0, 0]], [for (p = profile) [p[1]/2, p[0]]], [[0, height]]));
    // 方形底座（含圓角），向上漸縮融入圓形頸部
    hull() {
      linear_extrude(0.6) rounded_square_2d(base_w, base_r);
      translate([0, 0, 9.0]) linear_extrude(0.6) rounded_square_2d(base_w, base_r);
      translate([0, 0, 15.5]) linear_extrude(0.6) circle(d = 33.2);
    }
  }
}

// 握把上的環繞手指凹槽（讓手掌握住時穩定接觸銅箔）
module grip_recess() {
  z0 = 31.0; z1 = 41.0; depth = 1.2;
  rotate_extrude()
    polygon([
      [radius_at(z0) - depth, z0],
      [radius_at(z0) + 3,     z0 - 1.2],
      [radius_at(z0) + 3,     z1 + 1.2],
      [radius_at(z1) - depth, z1]
    ]);
}

module sockets() {
  for (p = pts)
    translate([p[0], p[1], -0.01])
      cylinder(d = socket_d, h = socket_depth + 0.01);
}

module capsule_2d(a, b, w) {
  hull() {
    translate(a) circle(d = w);
    translate(b) circle(d = w);
  }
}

// 底面銅箔槽：把四個凹槽串起來，並延伸到底座前緣（y 負方向）
module bottom_channels() {
  translate([0, 0, -0.01]) linear_extrude(chan_depth + 0.01) {
    capsule_2d(pts[1], pts[0], chan_w); // B-A
    capsule_2d(pts[0], pts[3], chan_w); // A-D
    capsule_2d(pts[3], pts[2], chan_w); // D-C
    capsule_2d(pts[2], pts[1], chan_w); // C-B
    // 從 C-D 之間的邊往前緣拉出一條槽，接到側面上行槽
    capsule_2d([-1.0, -11.4], [-1.0, -21.0], chan_w);
  }
}

// 側面上行槽：沿 -Y 側面從底面爬到握把凹槽
// 以一連串貼著外表面的小方塊切除，深度 chan_depth
module side_channel() {
  x = -1.0;
  steps = 80;
  z_top = 36.0;
  for (i = [0 : steps - 1]) {
    z = 0.2 + (z_top - 0.2) * i / (steps - 1);
    ysurf = -outer_y(z);
    translate([x, ysurf - 0.2, z])
      cube([chan_w, chan_depth + 0.2, 0.9], center = false);
    // cube placed so it cuts chan_depth into the surface
  }
}

// 外表面在 -Y 方向的距離（方形底座與圓形身體取大者的近似）
function outer_y(z) =
  let (rz = radius_at(max(z, 0)))
  let (sq = (z <= 9.0) ? 20.0 : (z >= 15.5 ? 0 : 20.0 - (z - 9.0) * (20.0 - 16.6) / 6.5))
  max(rz, sq);

difference() {
  body();
  grip_recess();
  sockets();
  bottom_channels();
  side_channel();
}
