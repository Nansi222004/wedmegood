import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from '../../../components/ui/Icon';
import { vendorApi } from '../vendorApi';
import { WEATHER_ICON, dayKey, fmtDate } from '../enquiries/helpers';

const BOOKED = ['Confirmed', 'In Progress', 'Completed'];

const Fact = ({ label, value }) => (value === null || value === undefined ? null : (
  <div>
    <dt className="text-[11px] text-slate-600">{label}</dt>
    <dd className="text-[13px] font-semibold text-slate-900">{value}</dd>
  </div>
));

const TodayWeather = ({ weather }) => {
  if (!weather) return <p className="text-[12.5px] text-slate-600">Loading the weather...</p>;
  if (!weather.available) return <p className="text-[12.5px] text-slate-600">{weather.reason}</p>;
  const { now, today, city } = weather;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="text-[34px] leading-none" aria-hidden="true">{WEATHER_ICON[now.icon]}</span>
        <div className="flex-1 min-w-0">
          <p className="text-[12px] text-slate-600">Today in {city}</p>
          <p className="text-[15px] font-semibold text-slate-900">{now.temp !== null ? `${now.temp}°C, ` : ''}{now.condition}</p>
        </div>
        {today.rainChance !== null && (
          <div className={`rounded-xl px-3 py-1.5 text-center ${today.rainChance >= 40 ? 'bg-amber-100 text-amber-900' : 'bg-sky-50 text-sky-900'}`}>
            <p className="text-[18px] font-semibold leading-tight">{today.rainChance}%</p>
            <p className="text-[10.5px] leading-tight">rain chance</p>
          </div>
        )}
      </div>
      <dl className="grid grid-cols-4 gap-x-3 gap-y-2">
        <Fact label="High / Low" value={`${today.tempMax}° / ${today.tempMin}°`} />
        <Fact label="Feels like" value={now.feelsLike !== null ? `${now.feelsLike}°` : null} />
        <Fact label="Humidity" value={now.humidity !== null ? `${now.humidity}%` : null} />
        <Fact label="Wind" value={now.wind !== null ? `${now.wind} km/h` : null} />
        <Fact label="Rainfall" value={today.rainMm !== null ? `${today.rainMm} mm` : null} />
        <Fact label="UV index" value={today.uvIndex} />
        <Fact label="Sunrise" value={today.sunrise} />
        <Fact label="Sunset" value={today.sunset} />
      </dl>
      <div className="grid grid-cols-6 gap-1 pt-1">
        {weather.days.slice(1).map(d => (
          <div key={d.date} title={d.condition} className="text-center rounded-lg bg-slate-50 py-1.5">
            <p className="text-[11px] text-slate-600">{new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}</p>
            <p className="text-[16px] leading-snug" aria-label={d.condition}>{WEATHER_ICON[d.icon]}</p>
            <p className="text-[11px] font-semibold text-slate-900">{d.tempMax}°</p>
            <p className="text-[10.5px] text-sky-800">{d.rainChance ?? 0}%</p>
          </div>
        ))}
      </div>
    </div>
  );
};

/** Booked dates in red, available dates in green, with today's weather */
const BookingCalendarCard = ({ bookings }) => {
  const navigate = useNavigate();
  const today = dayKey(Date.now());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [weather, setWeather] = useState(null);
  const [blocked, setBlocked] = useState([]);

  useEffect(() => {
    let alive = true;
    const token = localStorage.getItem('vendorToken');
    vendorApi.getWeatherToday(token)
      .then(r => { if (alive) setWeather(r.success ? r.data : { available: false, reason: 'The weather is not available right now' }); })
      .catch(() => { if (alive) setWeather({ available: false, reason: 'The weather is not available right now' }); });
    vendorApi.getBlockedDates(token).then(r => { if (alive && r.success) setBlocked(r.data.map(d => String(d).slice(0, 10))); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // A cancelled booking is not in here, so its date turns green by itself
  const byDay = useMemo(() => {
    const map = new Map();
    for (const b of bookings) {
      if (!BOOKED.includes(b.status)) continue;
      const key = dayKey(b.eventDate);
      map.set(key, [...(map.get(key) || []), b]);
    }
    return map;
  }, [bookings]);

  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const move = (n) => setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
  const picked = byDay.get(selected) || [];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm p-3.5 sm:p-5 grid gap-5 lg:grid-cols-2" aria-label="Booking calendar and weather">
      <div>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-[15px] font-semibold text-slate-900">{first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2>
          <div className="flex gap-1.5">
            <button type="button" aria-label="Previous month" onClick={() => move(-1)} className="h-8 w-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"><Icon name="chevronLeft" size="xs" /></button>
            <button type="button" aria-label="Next month" onClick={() => move(1)} className="h-8 w-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"><Icon name="chevronRight" size="xs" /></button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="text-[11px] text-slate-600 py-0.5">{d}</span>)}
          {Array.from({ length: first.getUTCDay() }, (_, i) => <span key={`b${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const key = `${month}-${String(i + 1).padStart(2, '0')}`;
            const state = byDay.has(key) ? 'booked' : blocked.includes(key) ? 'blocked' : key < today ? 'past' : 'available';
            const tone = { booked: 'bg-red-600 text-white', blocked: 'bg-slate-300 text-slate-800', past: 'bg-white text-slate-400', available: 'bg-green-600 text-white' }[state];
            return (
              <button key={key} type="button" onClick={() => setSelected(key)} aria-pressed={selected === key} aria-label={`${fmtDate(`${key}T00:00:00+05:30`)}, ${state}`}
                className={`h-9 rounded-lg text-[13px] font-medium cursor-pointer ${tone} ${selected === key ? 'ring-2 ring-offset-1 ring-slate-900' : ''} ${key === today ? 'underline underline-offset-4' : ''}`}>
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5 text-[12px] text-slate-700">
          <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-red-600" /> Booked</span>
          <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-green-600" /> Available</span>
          <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-slate-300" /> Blocked by you</span>
        </div>
        <div className="mt-3 text-[13px] text-slate-800">
          {picked.length > 0 ? picked.map(b => (
            <button key={b._id} type="button" onClick={() => navigate(`/vendor/bookings?booking=${b._id}`)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5 mb-1.5 text-left cursor-pointer">
              <span className="min-w-0"><b className="block font-semibold truncate">{b.customerName}</b><span className="block text-[12px] text-slate-600 truncate">{b.location}</span></span>
              <Icon name="chevronRight" size="xs" className="shrink-0" />
            </button>
          )) : <p className="text-[12.5px] text-slate-600">{fmtDate(`${selected}T00:00:00+05:30`)}: {blocked.includes(selected) ? 'blocked by you' : 'no booking'}</p>}
          <Link to="/vendor/calendar" className="inline-block mt-1 text-[12.5px] font-semibold text-[#8E0F43] underline underline-offset-2">Open full calendar</Link>
        </div>
      </div>
      <div className="lg:border-l lg:border-slate-100 lg:pl-5">
        <h2 className="text-[15px] font-semibold text-slate-900 mb-2">Weather report</h2>
        <TodayWeather weather={weather} />
      </div>
    </section>
  );
};

export default BookingCalendarCard;
