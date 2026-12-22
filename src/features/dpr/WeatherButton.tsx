import { useEffect, useRef, useState } from 'react'
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Snowflake, Sun } from 'lucide-react'
import { toast } from '../../lib/feedback'
import { getErrorMessage } from '../../lib/errors'
import { fetchWeather } from '../../lib/weather'

// First match wins; the words are the ones describeWeather gives, and those picked by hand on older reports.
const ICONS = [
  [/thunder/i, CloudLightning],
  [/snow/i, Snowflake],
  [/rain/i, CloudRain],
  [/fog/i, CloudFog],
  [/partly/i, CloudSun],
  [/cloud/i, Cloud],
  [/clear|hot/i, Sun],
] as const

/** An icon that looks up today's weather in the project's city and shows it. Other days only show what was saved. */
export function WeatherButton({ city, value, isToday, onFound }: { city: string; value: string; isToday: boolean; onFound: (weather: string) => void }) {
  const [busy, setBusy] = useState(false)
  // The answer arrives later: hand it to the form as it is then, and to nothing once the form is closed.
  const latest = useRef(onFound)
  const open = useRef(true)
  useEffect(() => {
    latest.current = onFound
  })
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])

  const Icon = ICONS.find(([word]) => word.test(value))?.[1] ?? CloudSun

  async function look() {
    if (!city) return toast('error', 'This project has no city, so its weather cannot be looked up.')
    setBusy(true)
    try {
      const weather = await fetchWeather(city)
      if (open.current) latest.current(weather)
    } catch (err) {
      toast('error', getErrorMessage(err, 'Could not get the weather.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dpr-weather">
      <button
        type="button"
        className="dpr-weather-btn"
        onClick={() => void look()}
        disabled={busy || !isToday}
        aria-label={city ? `Get today's weather in ${city}` : "Get today's weather"}
        title={isToday ? "Get today's weather" : "Weather can be looked up only for today's report"}
      >
        <Icon size={22} aria-hidden />
      </button>
      <span aria-live="polite">{busy ? 'Checking…' : value}</span>
    </div>
  )
}
