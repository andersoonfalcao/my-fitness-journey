package app.forma;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Sends the band's data every two hours or so, and when the app opens. */
public class SyncJob extends JobService {
    private static final int PERIODIC = 1, NOW = 2;
    private static final long EVERY_MS = 2 * 3_600_000L, FRESH_MS = 10 * 60_000L;

    static void schedule(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (new Store(c).key() == null || s.getPendingJob(PERIODIC) != null) return;
        s.schedule(job(c, PERIODIC).setPeriodic(EVERY_MS).setPersisted(true).build());
    }

    static void now(Context c) {
        Store store = new Store(c);
        if (store.key() == null || System.currentTimeMillis() - store.lastAt() < FRESH_MS) return;
        c.getSystemService(JobScheduler.class).schedule(job(c, NOW).setExpedited(true).build());
    }

    private static JobInfo.Builder job(Context c, int id) {
        return new JobInfo.Builder(id, new ComponentName(c, SyncJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
    }

    @Override public boolean onStartJob(JobParameters params) {
        new Thread(() -> jobFinished(params, HealthSync.run(this).outcome == HealthSync.Outcome.FAILED)).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) { return true; }
}
