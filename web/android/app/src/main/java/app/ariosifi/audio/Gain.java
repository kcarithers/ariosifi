package app.ariosifi.audio;

/** Sample-accurate gain ramp, advanced by the render thread. Linear or equal-power shaped. */
final class Gain {
    static final int RATE = PcmDecoder.RATE;
    private volatile float from, to;
    private volatile long total = 1, pos = 1;
    private volatile int shape; // 0 linear, 1 sin (fade in), 2 cos (fade out)
    private float value;

    Gain(float v) { value = from = to = v; }

    synchronized void go(float target, double seconds) { go(target, seconds, 0); }

    synchronized void go(float target, double seconds, int shape) {
        from = value; to = target; this.shape = shape;
        total = Math.max(1, (long) (seconds * RATE)); pos = 0;
    }

    float target() { return to; }
    float value() { return value; }

    /** Value for the next sample. */
    float next() {
        if (pos >= total) return value = to;
        double x = (double) pos++ / total;
        double k = shape == 1 ? Math.sin(x * Math.PI / 2) : shape == 2 ? 1 - Math.cos(x * Math.PI / 2) : x;
        return value = (float) (from + (to - from) * k);
    }

    boolean moving() { return pos < total; }

    /** Slider position 0..1 to linear gain; identical to web/src/audio/curves.ts sliderToGain. */
    static float fromSlider(double p) {
        p = Math.min(1, Math.max(0, p));
        if (p == 0) return 0;
        return (float) (Math.pow(10, (-48 * (1 - p)) / 20) * Math.min(1, p / 0.05));
    }
}
