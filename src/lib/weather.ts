// Today's weather at a project's city. MET Norway (free for business use, with credit) gives the forecast;
// OpenStreetMap's Nominatim turns the city name into a position, once per city. Only the city leaves the app.
// Both are used lightly and only when someone taps the button, as their terms ask.

/** "Partly cloudy, 24°C" from MET Norway's symbol code, such as "partlycloudy_day", and a temperature. */
export function describeWeather(symbol: string, temperature?: number): string {
  const code = symbol.replace(/_(day|night|polartwilight)$/, '')
  const word = code.includes('thunder')
    ? 'Thunderstorm'
    : code.includes('snow') || code.includes('sleet')
      ? 'Snow'
      : code.includes('rain')
        ? 'Rain'
        : code === 'fog'
          ? 'Fog'
          : code === 'cloudy'
            ? 'Cloudy'
            : code === 'partlycloudy'
              ? 'Partly cloudy'
              : 'Clear'
  return temperature === undefined ? word : `${word}, ${Math.round(temperature)}°C`
}

async function getJson(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error('The weather service did not answer.')
  return response.json()
}

async function position(city: string): Promise<{ lat: string; lon: string }> {
  const key = `lis.weather.place.${city.toLowerCase()}`
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? 'null') as { lat: string; lon: string } | null
    if (kept) return kept
  } catch {
    // Look it up again.
  }
  const found = (await getJson(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&q=${encodeURIComponent(city)}`
  )) as { lat: string; lon: string }[]
  if (!found.length) throw new Error(`Could not find ${city} on the map.`)
  // MET Norway refuses more than four decimals.
  const place = { lat: Number(found[0].lat).toFixed(4), lon: Number(found[0].lon).toFixed(4) }
  try {
    localStorage.setItem(key, JSON.stringify(place))
  } catch {
    // Not kept: it is looked up again next time.
  }
  return place
}

export async function fetchWeather(city: string): Promise<string> {
  const { lat, lon } = await position(city)
  const forecast = (await getJson(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`)) as {
    properties: {
      timeseries: {
        data: { instant: { details: { air_temperature?: number } }; next_1_hours?: { summary: { symbol_code: string } } }
      }[]
    }
  }
  const now = forecast.properties.timeseries[0]?.data
  if (!now?.next_1_hours) throw new Error('No weather for this place just now.')
  return describeWeather(now.next_1_hours.summary.symbol_code, now.instant.details.air_temperature)
}
