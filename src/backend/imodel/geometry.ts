/* Geometry builders. All coordinates are metres in the local engineering frame
 * (x east, y north, z up) and relative to the element's placement origin. */
import type { Id64String } from "@itwin/core-bentley";
import { GeometryStreamBuilder, type GeometryStreamProps } from "@itwin/core-common";
import { Box, LineString3d, Loop, Point3d, Range3d, Sphere } from "@itwin/core-geometry";

const done = (b: GeometryStreamBuilder): GeometryStreamProps => b.geometryStream;

export function boxGeom(dx: number, dy: number, dz: number): GeometryStreamProps {
  const b = new GeometryStreamBuilder();
  b.appendGeometry(Box.createRange(Range3d.createXYZXYZ(0, 0, 0, dx, dy, dz), true)!);
  return done(b);
}

/** Floor outline on the category's default sub-category + translucent volume on `volumeSubCategoryId`. */
export function roomGeom(dx: number, dy: number, dz: number, volumeSubCategoryId: Id64String): GeometryStreamProps {
  const b = new GeometryStreamBuilder();
  b.appendGeometry(LineString3d.create([[0, 0, 0.005], [dx, 0, 0.005], [dx, dy, 0.005], [0, dy, 0.005], [0, 0, 0.005]].map((p) => Point3d.create(p[0], p[1], p[2]))));
  b.appendSubCategoryChange(volumeSubCategoryId);
  b.appendGeometry(Box.createRange(Range3d.createXYZXYZ(0, 0, 0, dx, dy, dz), true)!);
  return done(b);
}

export function sphereGeom(r: number): GeometryStreamProps {
  const b = new GeometryStreamBuilder();
  b.appendGeometry(Sphere.createCenterRadius(Point3d.createZero(), r));
  return done(b);
}

/** Flat diamond (rotated square) in the XY plane. */
export function diamondGeom(size: number): GeometryStreamProps {
  const b = new GeometryStreamBuilder();
  b.appendGeometry(Loop.createPolygon([Point3d.create(size, 0), Point3d.create(0, size), Point3d.create(-size, 0), Point3d.create(0, -size), Point3d.create(size, 0)]));
  return done(b);
}

/** Camera frustum wedge in XY: apex at origin, opening along yaw (deg from +x, CCW) with the given HFOV. */
export function frustumGeom(yawDeg: number, hfovDeg: number, len: number): GeometryStreamProps {
  const yaw = (yawDeg * Math.PI) / 180, h = (hfovDeg * Math.PI) / 360;
  const p = (a: number) => Point3d.create(Math.cos(a) * len, Math.sin(a) * len, 0);
  const b = new GeometryStreamBuilder();
  b.appendGeometry(Loop.createPolygon([Point3d.createZero(), p(yaw - h), p(yaw + h), Point3d.createZero()]));
  return done(b);
}

/** Filled polygons (outer rings only) at height z; rings are [[x,y],...]. */
export function polygonsGeom(rings: number[][][], z: number): GeometryStreamProps {
  const b = new GeometryStreamBuilder();
  for (const ring of rings) {
    if (ring.length < 3) continue;
    const pts = ring.map(([x, y]) => Point3d.create(x, y, z));
    if (!pts[0].isAlmostEqual(pts[pts.length - 1])) pts.push(pts[0].clone());
    b.appendGeometry(Loop.createPolygon(pts));
  }
  return done(b);
}

export function lineStringGeom(points: number[][]): GeometryStreamProps {
  const b = new GeometryStreamBuilder();
  b.appendGeometry(LineString3d.create(points.map(([x, y, z]) => Point3d.create(x, y, z ?? 0))));
  return done(b);
}

export function rectangleOutlineGeom(x0: number, y0: number, x1: number, y1: number, z: number): GeometryStreamProps {
  return lineStringGeom([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [x0, y0, z]]);
}
