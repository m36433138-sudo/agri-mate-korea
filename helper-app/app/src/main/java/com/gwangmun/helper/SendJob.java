package com.gwangmun.helper;

import android.app.job.JobParameters;
import android.app.job.JobService;

public class SendJob extends JobService {
    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            Inbox.scan(this, System.currentTimeMillis());
            boolean done = Bank.flush(this);
            // 15분마다 도는 일은 다시 시키지 않는다. 못 보낸 글은 JOB 이 맡는다
            jobFinished(p, p.getJobId() == Bank.JOB && !done);
        }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }
}
