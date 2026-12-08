package app.ariosifi.audio;

/**
 * Streams one track: a feeder thread decodes into a ring buffer (bounded preload), the render thread
 * reads from it. Underruns play silence and are counted as stalls.
 */
final class MusicSource implements Source {
    private static final int CAP = PcmDecoder.RATE * 4; // 4 s of frames
    private final float[] ring = new float[CAP * 2];
    private volatile long written, read;
    private volatile boolean eos, closed;
    private final Thread feeder;
    final double durationSec;
    volatile int stalls;

    MusicSource(String path) throws java.io.IOException {
        final PcmDecoder d = new PcmDecoder(path);
        durationSec = d.durationSec;
        feeder = new Thread(() -> {
            float[] tmp = new float[4096 * 2];
            try {
                while (!closed) {
                    long free = CAP - (written - read);
                    if (free < 4096) { Thread.sleep(20); continue; }
                    int n = d.read(tmp, 0, 4096);
                    if (n == 0) { eos = true; break; }
                    for (int i = 0; i < n; i++) {
                        int p = (int) ((written + i) % CAP) * 2;
                        ring[p] = tmp[i * 2];
                        ring[p + 1] = tmp[i * 2 + 1];
                    }
                    written += n;
                }
            } catch (InterruptedException ignored) {
            } catch (Exception e) {
                eos = true;
            } finally {
                d.close();
            }
        }, "ariosifi-decode");
        feeder.start();
    }

    /** Wait until at least `sec` seconds are buffered (or the file ended). */
    boolean awaitReady(double sec, long timeoutMs) throws InterruptedException {
        long until = System.currentTimeMillis() + timeoutMs;
        while (written < sec * PcmDecoder.RATE && !eos) {
            if (System.currentTimeMillis() > until) return false;
            Thread.sleep(20);
        }
        return written > 0;
    }

    double positionSec() { return (double) read / PcmDecoder.RATE; }
    boolean finished() { return eos && read >= written; }

    @Override
    public int render(float[] out, int n) {
        long avail = written - read;
        int k = (int) Math.min(n, avail);
        for (int i = 0; i < k; i++) {
            int p = (int) ((read + i) % CAP) * 2;
            out[i * 2] = ring[p];
            out[i * 2 + 1] = ring[p + 1];
        }
        for (int i = k * 2; i < n * 2; i++) out[i] = 0;
        if (k < n && !eos) stalls++;
        read += k;
        return k;
    }

    void close() {
        closed = true;
        feeder.interrupt();
    }
}
