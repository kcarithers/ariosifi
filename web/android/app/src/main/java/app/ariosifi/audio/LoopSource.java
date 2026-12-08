package app.ariosifi.audio;

/** Seamless loop over a decoded region, never restarted once started. */
final class LoopSource implements Source {
    private final float[] loop; // interleaved stereo, exactly one loop period
    private final int frames;
    private int pos;
    long rendered;

    /**
     * Cut [loopStart, loopEnd) from a decoded file, healing the seam with the lead-in first
     * (lossy codecs code the loop end and its lead-in copy differently; see web healLoopSeam).
     */
    LoopSource(float[] all, double loopStart, double loopEnd) {
        int s = (int) Math.round(loopStart * PcmDecoder.RATE);
        int e = (int) Math.round(loopEnd * PcmDecoder.RATE);
        int total = all.length / 2;
        if (e > total) e = total;
        int fade = Math.min((int) (0.01 * PcmDecoder.RATE), s);
        for (int i = 0; i < fade; i++) {
            float w = (float) (i + 1) / fade;
            for (int c = 0; c < 2; c++) {
                int a = (e - fade + i) * 2 + c, b = (s - fade + i) * 2 + c;
                all[a] = all[a] * (1 - w) + all[b] * w;
            }
        }
        frames = e - s;
        loop = new float[frames * 2];
        System.arraycopy(all, s * 2, loop, 0, frames * 2);
    }

    double playhead() { return (double) pos / PcmDecoder.RATE; }

    @Override
    public int render(float[] out, int n) {
        int done = 0;
        while (done < n) {
            int k = Math.min(n - done, frames - pos);
            System.arraycopy(loop, pos * 2, out, done * 2, k * 2);
            pos += k;
            done += k;
            if (pos >= frames) pos = 0;
        }
        rendered += n;
        return n;
    }
}
