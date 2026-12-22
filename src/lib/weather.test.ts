import { describe, expect, it } from 'vitest'
import { describeWeather } from './weather'

describe('describeWeather', () => {
  it('puts the service codes in plain words', () => {
    expect(describeWeather('clearsky_day', 24.4)).toBe('Clear, 24°C')
    expect(describeWeather('partlycloudy_night', 9.5)).toBe('Partly cloudy, 10°C')
    expect(describeWeather('lightrainshowers_day')).toBe('Rain')
    expect(describeWeather('heavyrainandthunder', 30)).toBe('Thunderstorm, 30°C')
    expect(describeWeather('fog', 5)).toBe('Fog, 5°C')
  })
})
