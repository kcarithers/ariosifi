package app.ariosifi.audio;

/** Something the mixer can pull stereo frames from. Called on the render thread only. */
interface Source {
    /** Fill out[0..frames*2) with interleaved stereo. Returns frames produced (rest is silence). */
    int render(float[] out, int frames);
}
