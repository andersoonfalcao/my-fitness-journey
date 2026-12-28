package fake;

import android.app.Activity;
import android.health.connect.*;
import android.health.connect.datatypes.*;
import android.health.connect.datatypes.Record;
import android.health.connect.datatypes.units.Energy;
import android.os.Bundle;
import android.os.OutcomeReceiver;
import android.util.Log;
import java.time.*;
import java.util.*;

/** Yesterday: 8.000 steps, 2.200 kcal, 609 active kcal (549 of them at 06:30, the way Mi Fitness writes the night), 7 h of sleep ending 06:30, and a 40-minute strength workout at 18:00 around 120 bpm. */
public class Band extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        ZoneId z = ZoneId.systemDefault();
        LocalDate y = LocalDate.now(z).minusDays(1);
        Metadata m = new Metadata.Builder().build();
        List<Record> r = new ArrayList<>();
        for (int h = 8; h < 16; h++) r.add(new StepsRecord.Builder(m, at(y, h, 0, z), at(y, h, 30, z), 1000).build());
        for (int h = 0; h < 22; h++) r.add(new TotalCaloriesBurnedRecord.Builder(m, at(y, h, 5, z), at(y, h, 55, z), Energy.fromCalories(100_000)).build());
        r.add(new ActiveCaloriesBurnedRecord.Builder(m, at(y, 9, 0, z), at(y, 9, 30, z), Energy.fromCalories(60_000)).build());
        r.add(new ActiveCaloriesBurnedRecord.Builder(m, at(y, 6, 30, z), at(y, 7, 0, z), Energy.fromCalories(549_000)).build());
        Instant bed = at(y.minusDays(1), 23, 0, z), wake = at(y, 6, 30, z), up = at(y, 2, 0, z);
        r.add(new SleepSessionRecord.Builder(m, bed, wake).setStages(List.of(
            new SleepSessionRecord.Stage(bed, up, SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_LIGHT),
            new SleepSessionRecord.Stage(up, up.plusSeconds(1800), SleepSessionRecord.StageType.STAGE_TYPE_AWAKE),
            new SleepSessionRecord.Stage(up.plusSeconds(1800), wake, SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_DEEP))).build());
        List<HeartRateRecord.HeartRateSample> beats = new ArrayList<>();
        for (int i = 0; i < 40 * 6; i++) beats.add(new HeartRateRecord.HeartRateSample(i % 2 == 0 ? 115 : 125, at(y, 18, 0, z).plusSeconds(i * 10L)));
        r.add(new HeartRateRecord.Builder(m, at(y, 18, 0, z), at(y, 18, 40, z), beats).build());
        r.add(new ExerciseSessionRecord.Builder(m, at(y, 18, 0, z), at(y, 18, 40, z), ExerciseSessionType.EXERCISE_SESSION_TYPE_STRENGTH_TRAINING).build());
        getSystemService(HealthConnectManager.class).insertRecords(r, getMainExecutor(), new OutcomeReceiver<InsertRecordsResponse, HealthConnectException>() {
            @Override public void onResult(InsertRecordsResponse x) { Log.i("Banda", "gravou " + x.getRecords().size()); }
            @Override public void onError(HealthConnectException e) { Log.e("Banda", "erro " + e.getErrorCode() + " " + e.getMessage()); }
        });
    }

    private static Instant at(LocalDate d, int h, int min, ZoneId z) { return d.atTime(h, min).atZone(z).toInstant(); }
}
