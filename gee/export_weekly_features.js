// A Tiempo: exporta lluvia CHIRPS y una señal de agua superficial Sentinel-1.
// Ejecutar en el editor de Google Earth Engine, un año por exportación.
// Antes: cargar límites provinciales del INEC/HDX y reemplazar el asset y campo.

var PROVINCES_ASSET = 'projects/tu-proyecto/assets/provincias_ecuador';
var PROVINCE_FIELD = 'province';
var EXPORT_YEAR = 2024;
var VH_THRESHOLD_DB = -22; // Umbral inicial para explorar; calibrar y documentar antes de usar.

var provinces = ee.FeatureCollection(PROVINCES_ASSET);

function mondayOfIsoWeekOne(year) {
  var jan4 = new Date(Date.UTC(year, 0, 4));
  var offset = (jan4.getUTCDay() + 6) % 7;
  return ee.Date.fromYMD(year, 1, 4).advance(-offset, 'day');
}

var firstMonday = mondayOfIsoWeekOne(EXPORT_YEAR);
var nextMonday = mondayOfIsoWeekOne(EXPORT_YEAR + 1);
var weekCount = nextMonday.difference(firstMonday, 'week').round();
var weekNumbers = ee.List.sequence(1, weekCount);

var weeklyTables = ee.FeatureCollection(weekNumbers.map(function(weekNumber) {
  weekNumber = ee.Number(weekNumber);
  var start = firstMonday.advance(weekNumber.subtract(1), 'week');
  var end = start.advance(1, 'week');

  var rain = ee.ImageCollection('UCSB-CHG/CHIRPS/DAILY')
    .filterDate(start, end)
    .select('precipitation')
    .sum()
    .rename('rain_mm');

  var radar = ee.ImageCollection('COPERNICUS/S1_GRD')
    .filterBounds(provinces)
    .filterDate(start, end)
    .filter(ee.Filter.eq('instrumentMode', 'IW'))
    .filter(ee.Filter.listContains('transmitterReceiverPolarisation', 'VH'))
    .select('VH');

  var hasRadar = radar.size().gt(0);
  var noObservation = ee.Image.constant(0).rename('water').updateMask(ee.Image.constant(0));
  var water = ee.Image(ee.Algorithms.If(
    hasRadar,
    radar.median().lt(VH_THRESHOLD_DB).rename('water'),
    noObservation
  ));

  var rainByProvince = rain.reduceRegions({
    collection: provinces,
    reducer: ee.Reducer.mean(),
    scale: 5500,
    tileScale: 4
  });
  var waterByProvince = water.reduceRegions({
    collection: provinces,
    reducer: ee.Reducer.mean(),
    scale: 30,
    tileScale: 4
  });

  return rainByProvince.map(function(feature) {
    var name = feature.get(PROVINCE_FIELD);
    var waterFeature = ee.Feature(waterByProvince
      .filter(ee.Filter.eq(PROVINCE_FIELD, name))
      .first());
    var waterMean = waterFeature.get('mean');
    var waterPct = ee.Algorithms.If(
      ee.Algorithms.IsEqual(waterMean, null),
      null,
      ee.Number(waterMean).multiply(100)
    );
    return feature.set({
      year: EXPORT_YEAR,
      epi_week: weekNumber,
      week_start: start.format('YYYY-MM-dd'),
      rain_mm: feature.get('mean'),
      water_area_pct: waterPct,
      sentinel1_images: radar.size()
    }).select([PROVINCE_FIELD, 'year', 'epi_week', 'week_start', 'rain_mm', 'water_area_pct', 'sentinel1_images']);
  });
})).flatten();

Export.table.toDrive({
  collection: weeklyTables,
  description: 'a_tiempo_lluvia_agua_' + EXPORT_YEAR,
  fileFormat: 'CSV'
});
