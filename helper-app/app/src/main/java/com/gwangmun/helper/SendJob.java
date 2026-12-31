package com.gwangmun.helper;

import android.app.job.JobParameters;
import android.app.job.JobService;

public class SendJob extends JobService {
    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> jobFinished(p, !Bank.flush(this))).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }
}
