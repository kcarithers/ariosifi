package app.ariosifi.audio;

import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Pull decoder: read() returns interleaved stereo float frames at 48 kHz from any file MediaCodec
 * can decode (AAC/MP4, Opus, MP3). Mono is duplicated, extra channels dropped, other rates are
 * linearly resampled. Not thread safe; one reader at a time.
 */
final class PcmDecoder implements AutoCloseable {
    static final int RATE = 48000;
    private final MediaExtractor ex = new MediaExtractor();
    private final MediaCodec codec;
    private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
    private boolean inputDone, outputDone;
    private int srcRate = RATE, srcCh = 2;
    private boolean floatPcm = false;
    // decoded but not yet consumed source frames (stereo float at srcRate)
    private float[] pend = new float[0];
    private int pendPos = 0, pendLen = 0; // in frames
    private double resamplePos = 0; // fractional read position into pend
    final double durationSec;

    PcmDecoder(String path) throws IOException {
        ex.setDataSource(path);
        int track = -1;
        MediaFormat fmt = null;
        for (int i = 0; i < ex.getTrackCount(); i++) {
            MediaFormat f = ex.getTrackFormat(i);
            String mime = f.getString(MediaFormat.KEY_MIME);
            if (mime != null && mime.startsWith("audio/")) { track = i; fmt = f; break; }
        }
        if (track < 0) throw new IOException("no audio track");
        ex.selectTrack(track);
        srcRate = fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE);
        srcCh = fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
        durationSec = fmt.containsKey(MediaFormat.KEY_DURATION) ? fmt.getLong(MediaFormat.KEY_DURATION) / 1e6 : 0;
        codec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME));
        codec.configure(fmt, null, null, 0);
        codec.start();
    }

    /** Decode more source frames into pend. Returns false at end of stream. */
    private boolean fill() {
        while (!outputDone) {
            if (!inputDone) {
                int in = codec.dequeueInputBuffer(10000);
                if (in >= 0) {
                    ByteBuffer b = codec.getInputBuffer(in);
                    int n = ex.readSampleData(b, 0);
                    if (n < 0) {
                        codec.queueInputBuffer(in, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        inputDone = true;
                    } else {
                        codec.queueInputBuffer(in, 0, n, ex.getSampleTime(), 0);
                        ex.advance();
                    }
                }
            }
            int out = codec.dequeueOutputBuffer(info, 10000);
            if (out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                MediaFormat f = codec.getOutputFormat();
                srcRate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                srcCh = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                floatPcm = f.containsKey(MediaFormat.KEY_PCM_ENCODING)
                        && f.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT;
                continue;
            }
            if (out < 0) continue;
            if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true;
            ByteBuffer ob = codec.getOutputBuffer(out);
            if (ob != null && info.size > 0) {
                ob.position(info.offset).limit(info.offset + info.size);
                ob.order(ByteOrder.nativeOrder());
                int samples = floatPcm ? info.size / 4 : info.size / 2;
                int frames = samples / srcCh;
                append(ob, frames);
            }
            codec.releaseOutputBuffer(out, false);
            if (pendLen - pendPos > 0) return true;
        }
        return pendLen - pendPos > 0;
    }

    private void append(ByteBuffer ob, int frames) {
        // compact
        int keep = pendLen - pendPos;
        if (pendPos > 0) {
            System.arraycopy(pend, pendPos * 2, pend, 0, keep * 2);
            resamplePos -= pendPos;
            pendPos = 0;
            pendLen = keep;
        }
        if (pend.length < (pendLen + frames) * 2) {
            float[] n = new float[(pendLen + frames) * 2 + 8192];
            System.arraycopy(pend, 0, n, 0, pendLen * 2);
            pend = n;
        }
        for (int i = 0; i < frames; i++) {
            float l, r;
            if (floatPcm) {
                l = ob.getFloat();
                r = srcCh > 1 ? ob.getFloat() : l;
                for (int c = 2; c < srcCh; c++) ob.getFloat();
            } else {
                l = ob.getShort() / 32768f;
                r = srcCh > 1 ? ob.getShort() / 32768f : l;
                for (int c = 2; c < srcCh; c++) ob.getShort();
            }
            pend[(pendLen + i) * 2] = l;
            pend[(pendLen + i) * 2 + 1] = r;
        }
        pendLen += frames;
    }

    /** Read up to `frames` stereo frames at 48 kHz into out[offset...]. Returns frames read; 0 at end. */
    int read(float[] out, int offset, int frames) {
        int done = 0;
        if (srcRate == RATE) {
            while (done < frames) {
                if (pendLen - pendPos <= 0 && !fill()) break;
                int n = Math.min(frames - done, pendLen - pendPos);
                System.arraycopy(pend, pendPos * 2, out, (offset + done) * 2, n * 2);
                pendPos += n;
                done += n;
            }
            return done;
        }
        double step = (double) srcRate / RATE;
        while (done < frames) {
            while (resamplePos + 1 >= pendLen) {
                if (!fill()) return done;
            }
            int i = (int) resamplePos;
            float t = (float) (resamplePos - i);
            out[(offset + done) * 2] = pend[i * 2] + (pend[i * 2 + 2] - pend[i * 2]) * t;
            out[(offset + done) * 2 + 1] = pend[i * 2 + 1] + (pend[i * 2 + 3] - pend[i * 2 + 1]) * t;
            resamplePos += step;
            pendPos = Math.max(0, (int) resamplePos - 1);
            done++;
        }
        return done;
    }

    /** Decode a whole file to interleaved stereo 48 kHz floats. */
    static float[] decodeAll(String path) throws IOException {
        try (PcmDecoder d = new PcmDecoder(path)) {
            float[] buf = new float[RATE * 2 * 30];
            int frames = 0;
            while (true) {
                if ((frames + 4096) * 2 > buf.length) {
                    float[] n = new float[buf.length * 2];
                    System.arraycopy(buf, 0, n, 0, frames * 2);
                    buf = n;
                }
                int r = d.read(buf, frames, 4096);
                if (r == 0) break;
                frames += r;
            }
            float[] outBuf = new float[frames * 2];
            System.arraycopy(buf, 0, outBuf, 0, frames * 2);
            return outBuf;
        }
    }

    @Override
    public void close() {
        try { codec.stop(); } catch (Exception ignored) { }
        codec.release();
        ex.release();
    }
}
