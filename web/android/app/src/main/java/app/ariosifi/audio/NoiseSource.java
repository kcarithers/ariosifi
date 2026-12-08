package app.ariosifi.audio;

/** Continuous DC-free colored noise; same filters as web/src/audio/worklets.js. */
final class NoiseSource implements Source {
    private final boolean pink;
    private final float[][] b = new float[2][7];
    private final float[] brown = new float[2], dcx = new float[2], dcy = new float[2];
    private long seed = System.nanoTime();
    long rendered;

    NoiseSource(String color) { pink = "pink".equals(color); }

    private float white() { // xorshift, allocation and lock free
        seed ^= seed << 13; seed ^= seed >>> 7; seed ^= seed << 17;
        return ((seed >>> 40) / (float) (1L << 23)) * 2f - 1f;
    }

    @Override
    public int render(float[] out, int n) {
        for (int i = 0; i < n; i++) {
            for (int c = 0; c < 2; c++) {
                float w = white(), y;
                if (pink) {
                    float[] s = b[c];
                    s[0] = 0.99886f * s[0] + w * 0.0555179f;
                    s[1] = 0.99332f * s[1] + w * 0.0750759f;
                    s[2] = 0.969f * s[2] + w * 0.153852f;
                    s[3] = 0.8665f * s[3] + w * 0.3104856f;
                    s[4] = 0.55f * s[4] + w * 0.5329522f;
                    s[5] = -0.7616f * s[5] - w * 0.016898f;
                    y = (s[0] + s[1] + s[2] + s[3] + s[4] + s[5] + s[6] + w * 0.5362f) * 0.11f;
                    s[6] = w * 0.115926f;
                } else {
                    brown[c] = (brown[c] + 0.02f * w) / 1.02f;
                    y = brown[c] * 3.5f;
                }
                float dc = y - dcx[c] + 0.9995f * dcy[c];
                dcx[c] = y; dcy[c] = dc;
                out[i * 2 + c] = dc;
            }
        }
        rendered += n;
        return n;
    }
}
