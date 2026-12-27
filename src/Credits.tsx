type Credit = {
  name: string
  url?: string
  license?: string
  use: string
}

const credits: Credit[] = [
  {
    name: 'Esri',
    url: 'https://www.esri.com/',
    use: 'ArcGIS Maps SDK for JavaScript, map components, hosted scene and tile services, and application rendering.',
  },
  {
    name: 'Esri World Terrain',
    url: 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer',
    use: 'Global terrain elevation and surface elevation readouts.',
  },
  {
    name: 'Esri World Hillshade',
    url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer',
    use: 'Basemap hillshade imagery beneath the hosted winter relief.',
  },
  {
    name: 'swisstopo',
    url: 'https://www.swisstopo.admin.ch/',
    use: 'Place-name snapshots, Swiss TLM3D lift geometry, buildings, winter relief data, and slope steepness imagery.',
  },
  {
    name: 'Hosted winter relief',
    url: 'https://tiles.arcgis.com/tiles/oQnbmhWcCuy4gMUa/arcgis/rest/services/skitouring__relief_winter_maxres_tif/MapServer',
    use: 'Winter terrain and hillshade imagery for the Jungfrau region.',
  },
  {
    name: 'Swiss buildings',
    url: 'https://services6.arcgis.com/oQnbmhWcCuy4gMUa/arcgis/rest/services/Swiss__buildings_firn_wm/SceneServer',
    use: 'Hosted Swiss 3D building scene content.',
  },
  {
    name: 'Hosted trees',
    url: 'https://services6.arcgis.com/oQnbmhWcCuy4gMUa/arcgis/rest/services/skitouring__trees_50pct_wgs84/SceneServer/layers/0',
    use: 'Jungfrau tree locations and hosted point scene content.',
  },
  {
    name: 'Esri 3D Vegetation',
    url: 'https://www.arcgis.com/home/item.html?id=5dd5accbcd5d470483f34d033ced26a7',
    use: 'Spruce and larch 3D vegetation symbols; displayed species are visual approximations.',
  },
  {
    name: 'OpenStreetMap',
    url: 'https://www.openstreetmap.org/copyright',
    license: 'ODbL',
    use: 'Funicular and rack-railway geometry and names in the lift and railway snapshot.',
  },
  {
    name: 'geo.admin.ch',
    url: 'https://api3.geo.admin.ch/',
    use: 'Swiss map and transport data used to generate the local lift and place-name snapshots.',
  },
  {
    name: 'Firn',
    use: 'The original prototype supplied lift models and GLB assets, relief workflows, and bundled sample geometry.',
  },
  {
    name: 'Jungfrau Railways',
    url: 'https://www.jungfrau.ch/en-gb/live/operating-info/',
    use: 'Official live lift status and published operating information.',
  },
  {
    name: 'LiftRadar',
    url: 'https://liftradar.eu/',
    use: 'Public Jungfrau lift-status fallback data. Status sources are displayed with the live feed.',
  },
  {
    name: 'Schilthorn - Piz Gloria',
    url: 'https://schilthorn.ch/en/Infos/Timetable__and__Tariff',
    use: 'Mürren-Schilthorn timetable information and route schedules.',
  },
  {
    name: 'Mürren tourism',
    url: 'https://muerren.swiss/en/service/operational-status/winter-sports-report.html',
    use: 'Mürren-Schilthorn winter-sports area opening and operating-information fallback.',
  },
  {
    name: 'SLF',
    url: 'https://www.slf.ch/',
    use: 'Avalanche and snow information context; the app also consults published slope-risk information where relevant.',
  },
  {
    name: 'Open-Meteo',
    url: 'https://open-meteo.com/',
    license: 'CC BY 4.0',
    use: 'Modelled weather forecasts and current conditions.',
  },
  {
    name: 'MeteoSwiss',
    url: 'https://opendatadocs.meteoswiss.ch/a-data-groundbased/a1-automatic-weather-stations',
    use: 'SwissMetNet station metadata and live weather observations.',
  },
  {
    name: 'Bundled lift GLB models',
    use: 'Cabins, T-bars, heads, and pylons copied into the app for approximate 3D lift visualization.',
  },
]

export function Credits() {
  return (
    <section className="credits" aria-labelledby="credits-heading">
      <h2 id="credits-heading">Credits</h2>
      <p>Data sources used by the application.</p>
      <div className="credits-list" tabIndex={0} aria-label="Scrollable data source credits">
        {credits.map(credit => (
          <article className="credit" key={credit.name}>
            <h3>
              {credit.url
                ? <a href={credit.url} target="_blank" rel="noreferrer">{credit.name}</a>
                : credit.name}
            </h3>
            {credit.license && <p className="credit-license">{credit.license}</p>}
            <p>{credit.use}</p>
          </article>
        ))}
      </div>
    </section>
  )
}
