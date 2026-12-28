package app.forma;

import android.content.Context;
import android.content.pm.PackageManager;
import android.health.connect.AggregateRecordsGroupedByPeriodResponse;
import android.health.connect.AggregateRecordsRequest;
import android.health.connect.HealthConnectException;
import android.health.connect.HealthConnectManager;
import android.health.connect.LocalTimeRangeFilter;
import android.health.connect.ReadRecordsRequestUsingFilters;
import android.health.connect.ReadRecordsResponse;
import android.health.connect.TimeInstantRangeFilter;
import android.health.connect.datatypes.*;
import android.health.connect.datatypes.Record;
import android.health.connect.datatypes.units.Energy;
import android.health.connect.datatypes.units.Length;
import android.os.OutcomeReceiver;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.Period;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.TreeMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Health Connect as the payload the server already understands (strava-worker/src/health-connect.ts): day totals for
 * steps, distance and calories, and the records themselves for sleep, heart and workouts.
 */
final class HealthReader {
    static final String BACKGROUND = "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND";
    static final String[] PERMISSIONS = {
        "STEPS", "DISTANCE", "ACTIVE_CALORIES_BURNED", "TOTAL_CALORIES_BURNED", "BASAL_METABOLIC_RATE", "SLEEP",
        "HEART_RATE", "RESTING_HEART_RATE", "HEART_RATE_VARIABILITY", "VO2_MAX", "EXERCISE",
    };
    private static final long HEART_BUCKET_MS = 60_000;

    private final Context context;
    private final HealthConnectManager health;
    private final ZoneId zone = ZoneId.systemDefault();

    HealthReader(Context c) { context = c; health = c.getSystemService(HealthConnectManager.class); }

    static String permission(String type) { return "android.permission.health.READ_" + type; }

    boolean may(String type) { return context.checkSelfPermission(permission(type)) == PackageManager.PERMISSION_GRANTED; }

    boolean mayAny() { for (String t : PERMISSIONS) if (may(t)) return true; return false; }

    /** Everything of the last `days` days, today included. Blocks: never on the main thread. */
    JSONObject read(int days) throws Exception {
        LocalDate first = LocalDate.now(zone).minusDays(days - 1L);
        Instant from = first.atStartOfDay(zone).toInstant(), to = Instant.now();
        JSONObject out = new JSONObject().put("app_version", "forma " + BuildConfig.VERSION_NAME).put("timezone", zone.getId()).put("timestamp", iso(to));

        if (may("STEPS")) out.put("steps", daily(first, StepsRecord.STEPS_COUNT_TOTAL, "count", Long::doubleValue));
        if (may("DISTANCE")) out.put("distance", daily(first, DistanceRecord.DISTANCE_TOTAL, "meters", Length::getInMeters));
        // Android's Energy counts calories, not kilocalories.
        if (may("ACTIVE_CALORIES_BURNED")) out.put("active_calories", daily(first, ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL, "calories", (Energy e) -> e.getInCalories() / 1000));
        if (may("ACTIVE_CALORIES_BURNED")) out.put("active_first", firstActive(from, to));
        if (may("TOTAL_CALORIES_BURNED")) out.put("total_calories", totalCalories(first, from, to));
        if (may("BASAL_METABOLIC_RATE")) {
            JSONArray a = new JSONArray();
            for (BasalMetabolicRateRecord r : records(BasalMetabolicRateRecord.class, from, to)) a.put(new JSONObject().put("time", iso(r.getTime())).put("watts", r.getBasalMetabolicRate().getInWatts()));
            out.put("basal_metabolic_rate", a);
        }
        // The night that ends on the first day starts the evening before.
        if (may("SLEEP")) out.put("sleep", sleep(from.minus(Duration.ofHours(12)), to));
        List<long[]> heart = may("HEART_RATE") ? heart(from, to) : new ArrayList<>();
        if (may("HEART_RATE")) out.put("heart_rate", buckets(heart));
        if (may("RESTING_HEART_RATE")) {
            JSONArray a = new JSONArray();
            for (RestingHeartRateRecord r : records(RestingHeartRateRecord.class, from, to)) a.put(new JSONObject().put("time", iso(r.getTime())).put("bpm", r.getBeatsPerMinute()));
            out.put("resting_heart_rate", a);
        }
        if (may("HEART_RATE_VARIABILITY")) {
            JSONArray a = new JSONArray();
            for (HeartRateVariabilityRmssdRecord r : records(HeartRateVariabilityRmssdRecord.class, from.minus(Duration.ofHours(6)), to))
                a.put(new JSONObject().put("time", iso(r.getTime())).put("rmssd_millis", r.getHeartRateVariabilityMillis()));
            out.put("heart_rate_variability", a);
        }
        if (may("VO2_MAX")) {
            JSONArray a = new JSONArray();
            for (Vo2MaxRecord r : records(Vo2MaxRecord.class, from, to)) a.put(new JSONObject().put("time", iso(r.getTime())).put("ml_per_kg_per_min", r.getVo2MillilitersPerMinuteKilogram()));
            out.put("vo2_max", a);
        }
        if (may("EXERCISE")) out.put("exercise", workouts(from, to, heart));
        return out;
    }

    // ---- day totals (Health Connect itself settles two apps counting the same walk)

    private <T> JSONArray daily(LocalDate first, AggregationType<T> type, String field, Function<T, Double> value) throws Exception {
        LocalDateTime now = LocalDateTime.now(zone);
        AggregateRecordsRequest<T> request = new AggregateRecordsRequest.Builder<T>(new LocalTimeRangeFilter.Builder().setStartTime(first.atStartOfDay()).setEndTime(now).build()).addAggregationType(type).build();
        Wait<List<AggregateRecordsGroupedByPeriodResponse<T>>> w = new Wait<>();
        health.aggregateGroupByPeriod(request, Period.ofDays(1), Runnable::run, w);
        JSONArray out = new JSONArray();
        for (AggregateRecordsGroupedByPeriodResponse<T> day : w.get()) {
            T v = day.get(type);
            if (v == null) continue;
            LocalDateTime start = day.getStartTime().toLocalDate().atStartOfDay(), next = start.plusDays(1);
            out.put(span(start.atZone(zone).toInstant(), (next.isAfter(now) ? now : next).atZone(zone).toInstant()).put(field, value.apply(v)));
        }
        return out;
    }

    /** Each app's first active calories of each day: Mi Fitness adds the night's resting burn to it, and the server takes that out. */
    private JSONArray firstActive(Instant from, Instant to) throws Exception {
        TreeMap<String, ActiveCaloriesBurnedRecord> first = new TreeMap<>();
        for (ActiveCaloriesBurnedRecord r : records(ActiveCaloriesBurnedRecord.class, from, to))
            first.merge(r.getStartTime().atZone(zone).toLocalDate() + " " + r.getMetadata().getDataOrigin().getPackageName(), r, (a, b) -> b.getStartTime().isBefore(a.getStartTime()) ? b : a);
        JSONArray out = new JSONArray();
        for (ActiveCaloriesBurnedRecord r : first.values()) out.put(span(r.getStartTime(), r.getEndTime()).put("calories", r.getEnergy().getInCalories() / 1000).put("metadata", origin(r)));
        return out;
    }

    /** The day totals plus the short records, which place a workout's calories in time. Days with no record are left out: Android fills them with an estimate. */
    private JSONArray totalCalories(LocalDate first, Instant from, Instant to) throws Exception {
        JSONArray out = new JSONArray();
        java.util.Set<LocalDate> written = new java.util.HashSet<>();
        for (TotalCaloriesBurnedRecord r : records(TotalCaloriesBurnedRecord.class, from, to)) {
            written.add(r.getStartTime().atZone(zone).toLocalDate());
            // One that starts at midnight would pass for the day's total.
            if (Duration.between(r.getStartTime(), r.getEndTime()).toMinutes() <= 120 && r.getStartTime().atZone(zone).toLocalTime().toSecondOfDay() > 0)
                out.put(span(r.getStartTime(), r.getEndTime()).put("calories", r.getEnergy().getInCalories() / 1000));
        }
        JSONArray totals = daily(first, TotalCaloriesBurnedRecord.ENERGY_TOTAL, "calories", (Energy e) -> e.getInCalories() / 1000);
        for (int i = 0; i < totals.length(); i++) {
            JSONObject d = totals.getJSONObject(i);
            if (written.contains(LocalDate.parse(d.getString("start_time").substring(0, 10)))) out.put(d);
        }
        return out;
    }

    // ---- sleep, heart, workouts

    private JSONArray sleep(Instant from, Instant to) throws Exception {
        JSONArray out = new JSONArray();
        for (SleepSessionRecord s : records(SleepSessionRecord.class, from, to)) {
            JSONArray stages = new JSONArray();
            for (SleepSessionRecord.Stage st : s.getStages()) stages.put(span(st.getStartTime(), st.getEndTime()).put("stage", stage(st.getType())));
            out.put(new JSONObject().put("session_end_time", iso(s.getEndTime())).put("duration_seconds", Duration.between(s.getStartTime(), s.getEndTime()).getSeconds()).put("stages", stages).put("metadata", origin(s)));
        }
        return out;
    }

    private static String stage(int type) {
        switch (type) {
            case SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING: return "sleeping";
            case SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_LIGHT: return "light";
            case SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_DEEP: return "deep";
            case SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_REM: return "rem";
            default: return "awake";
        }
    }

    /** {time, bpm} of every reading. */
    private List<long[]> heart(Instant from, Instant to) throws Exception {
        List<long[]> out = new ArrayList<>();
        for (HeartRateRecord r : records(HeartRateRecord.class, from, to))
            for (HeartRateRecord.HeartRateSample s : r.getSamples()) out.add(new long[] {s.getTime().toEpochMilli(), s.getBeatsPerMinute()});
        return out;
    }

    /** One mean per minute, so a day of readings stays small. */
    private JSONArray buckets(List<long[]> heart) throws JSONException {
        TreeMap<Long, long[]> minutes = new TreeMap<>();
        for (long[] h : heart) {
            long[] m = minutes.computeIfAbsent(h[0] / HEART_BUCKET_MS, k -> new long[2]);
            m[0] += h[1];
            m[1]++;
        }
        JSONArray out = new JSONArray();
        for (var e : minutes.entrySet()) out.put(new JSONObject().put("time", iso(Instant.ofEpochMilli(e.getKey() * HEART_BUCKET_MS))).put("avg", Math.round((double) e.getValue()[0] / e.getValue()[1])));
        return out;
    }

    private JSONArray workouts(Instant from, Instant to, List<long[]> heart) throws Exception {
        JSONArray out = new JSONArray();
        List<DistanceRecord> distances = may("DISTANCE") ? records(DistanceRecord.class, from, to) : new ArrayList<>();
        for (ExerciseSessionRecord s : records(ExerciseSessionRecord.class, from, to)) {
            long a = s.getStartTime().toEpochMilli(), b = s.getEndTime().toEpochMilli(), sum = 0, n = 0, max = 0;
            for (long[] h : heart) if (h[0] >= a && h[0] < b) { sum += h[1]; n++; max = Math.max(max, h[1]); }
            String app = s.getMetadata().getDataOrigin().getPackageName();
            double meters = 0;
            for (DistanceRecord d : distances)
                if (app.equals(d.getMetadata().getDataOrigin().getPackageName()) && !d.getStartTime().isBefore(s.getStartTime()) && !d.getEndTime().isAfter(s.getEndTime())) meters += d.getDistance().getInMeters();
            JSONObject w = span(s.getStartTime(), s.getEndTime()).put("type", sport(s.getExerciseType())).put("duration_seconds", (b - a) / 1000).put("distance_meters", meters).put("metadata", origin(s));
            if (n >= 5) w.put("avg_heart_rate_bpm", Math.round((double) sum / n)).put("max_heart_rate_bpm", max);
            out.put(w);
        }
        return out;
    }

    /** Names the server knows; Android's own numbers differ from the ones HC Webhook sends. */
    private static String sport(int type) {
        switch (type) {
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_BIKING: return "biking";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_BIKING_STATIONARY: return "biking_stationary";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_CALISTHENICS: return "calisthenics";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_ELLIPTICAL: return "elliptical";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING: return "high_intensity_interval_training";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_HIKING: return "hiking";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_PILATES: return "pilates";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_ROWING_MACHINE: return "rowing_machine";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING: return "running";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING_TREADMILL: return "running_treadmill";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_SOCCER: return "soccer";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_STAIR_CLIMBING: return "stair_climbing";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_STAIR_CLIMBING_MACHINE: return "stair_climbing_machine";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_STRENGTH_TRAINING: return "strength_training";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_SWIMMING_OPEN_WATER: return "swimming_open_water";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_SWIMMING_POOL: return "swimming_pool";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_WALKING: return "walking";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_WEIGHTLIFTING: return "weightlifting";
            case ExerciseSessionType.EXERCISE_SESSION_TYPE_YOGA: return "yoga";
            default: return "other_workout";
        }
    }

    // ---- shared

    private <T extends Record> List<T> records(Class<T> type, Instant from, Instant to) throws Exception {
        List<T> out = new ArrayList<>();
        long page = -1;
        do {
            ReadRecordsRequestUsingFilters.Builder<T> b = new ReadRecordsRequestUsingFilters.Builder<>(type)
                .setTimeRangeFilter(new TimeInstantRangeFilter.Builder().setStartTime(from).setEndTime(to).build()).setPageSize(1000);
            if (page != -1) b.setPageToken(page);
            Wait<ReadRecordsResponse<T>> w = new Wait<>();
            health.readRecords(b.build(), Runnable::run, w);
            ReadRecordsResponse<T> r = w.get();
            out.addAll(r.getRecords());
            page = r.getNextPageToken();
        } while (page != -1);
        return out;
    }

    private JSONObject span(Instant start, Instant end) throws JSONException { return new JSONObject().put("start_time", iso(start)).put("end_time", iso(end)); }

    private static JSONObject origin(Record r) throws JSONException { return new JSONObject().put("data_origin", r.getMetadata().getDataOrigin().getPackageName()); }

    private String iso(Instant t) { return DateTimeFormatter.ISO_OFFSET_DATE_TIME.format(t.truncatedTo(java.time.temporal.ChronoUnit.MILLIS).atZone(zone)); }

    /** Turns Health Connect's callback into a plain wait. */
    private static final class Wait<T> implements OutcomeReceiver<T, HealthConnectException> {
        private final CompletableFuture<T> f = new CompletableFuture<>();
        @Override public void onResult(T result) { f.complete(result); }
        @Override public void onError(HealthConnectException e) { f.completeExceptionally(e); }
        T get() throws Exception { return f.get(60, TimeUnit.SECONDS); }
    }
}
