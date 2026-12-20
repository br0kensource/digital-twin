/* ECSQL used by the frontend. Kept in one module so tests can run the same strings against the .bim. */
import type { TwinKind } from "../storeState";

/** element id + twin id for every DecomTwin class that represents a bundle object. */
export const ID_QUERIES: Record<Exclude<TwinKind, "other">, string> = {
  room: "SELECT ECInstanceId, TwinId FROM dtw.Room",
  asset: "SELECT ECInstanceId, TwinId FROM dtw.Asset",
  reading: "SELECT ECInstanceId, ReadingId FROM dtw.DoseReading",
  swab: "SELECT ECInstanceId, SwabId FROM dtw.Swab",
  air: "SELECT ECInstanceId, SampleId FROM dtw.AirSample",
  photo: "SELECT ECInstanceId, PhotoId FROM dtw.PhotoStation",
  record: "SELECT ECInstanceId, RecordId FROM dtw.LegacyRecord",
  document: "SELECT ECInstanceId, DocId FROM dtw.SurveyDocument",
  ghost: "SELECT ECInstanceId, TwinId FROM dtw.RemovedAssetGhost",
};

/** Spatial category ids by name (for layer toggles). */
export const CATEGORY_IDS_SQL = "SELECT ECInstanceId, CodeValue FROM bis.SpatialCategory";

/**
 * Records and documents linked to an element through dtw:RefersTo (one positional parameter: the target id).
 * Columns: [sourceId, "record"|"document", label, kind|docKind, date|number, reliability|revision, date]
 */
export const LINKED_ITEMS_SQL = `
SELECT l.SourceECInstanceId,
       IIF(r.ECInstanceId IS NULL, 'document', 'record'),
       COALESCE(r.UserLabel, d.UserLabel),
       COALESCE(r.Kind, d.DocKind),
       COALESCE(r.[Date], d.[Number]),
       COALESCE(r.Reliability, d.Revision),
       COALESCE(r.[Date], d.[Date])
FROM dtw.RefersTo l
LEFT JOIN dtw.LegacyRecord r ON r.ECInstanceId = l.SourceECInstanceId
LEFT JOIN dtw.SurveyDocument d ON d.ECInstanceId = l.SourceECInstanceId
WHERE l.TargetECInstanceId = ?`;

/** Sub-category holding the translucent room volumes. */
export const ROOM_VOLUME_SUBCATEGORY_SQL = "SELECT ECInstanceId FROM bis.SubCategory WHERE CodeValue = 'Volume'";
