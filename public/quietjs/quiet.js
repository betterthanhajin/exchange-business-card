/* Copyright 2016, Brian Armstrong
 * quiet.js includes compiled portions from other sources
 *  - liquid DSP, Copyright (c) 2007-2016 Joseph Gaeddert
 *  - libjansson, Copyright (c) 2009-2016 Petri Lehtinen
 *  - emscripten, Copyright (c) 2010-2016 Emscripten authors
 */

/** @namespace */
var Quiet = (function() {
    // sampleBufferSize is the number of audio samples we'll write per onaudioprocess call
    // must be a power of two. we choose the absolute largest permissible value
    // we implicitly assume that the browser will play back a written buffer without any gaps
    var sampleBufferSize = 16384;

    // initialization flags
    var emscriptenInitialized = false;
    var profilesFetched = false;
    var memoryInitializerPrefix = "";

    // profiles is the string content of quiet-profiles.json
    var profiles;

    // our local instance of window.AudioContext
    var audioCtx;

    // consumer callbacks. these fire once quiet is ready to create transmitter/receiver
    var readyCallbacks = [];
    var readyErrbacks = [];
    var failReason = "";

    var frameBufferSize = Math.pow(2, 14);

    // anti-gc
    var receivers = {};
    var receivers_idx = 0;

    // isReady tells us if we can start creating transmitters and receivers
    // we need the emscripten portion to be running and we need our
    // async fetch of the profiles to be completed
    function isReady() {
        return emscriptenInitialized && profilesFetched;
    };

    function isFailed() {
        return failReason !== "";
    };

    // start gets our AudioContext and notifies consumers that quiet can be used
    function start() {
        var len = readyCallbacks.length;
        for (var i = 0; i < len; i++) {
            readyCallbacks[i]();
        }
    };

    function initAudioContext() {
        if (!audioCtx || audioCtx.state === 'closed') {
            audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
    };

    function resumeAudioContext() {
        if (audioCtx.state === 'suspended' || audioCtx.state === 'interrupted') {
            return audioCtx.resume();
        }
    };

    function fail(reason) {
        failReason = reason;
        var len = readyErrbacks.length;
        for (var i = 0; i < len; i++) {
            readyErrbacks[i](reason);
        }
    };

    function checkInitState() {
        if (isReady()) {
            start();
        }
    };

    function onProfilesFetch(p) {
        profiles = p;
        profilesFetched = true;
        checkInitState();
    };

    // this is intended to be called only by emscripten
    function onEmscriptenInitialized() {
        emscriptenInitialized = true;
        checkInitState();
    };

    function onEmscriptenLocateFile(path, prefix) {
        if (path.endsWith(".mem")) {
            return memoryInitializerPrefix + path;
        }

        return prefix + path;
    };

    function setProfilesPrefix(prefix) {
        if (profilesFetched) {
            return;
        }
        if (!prefix.endsWith("/")) {
            prefix += "/";
        }
        var profilesPath = prefix + "quiet-profiles.json";

        var fetch = new Promise(function(resolve, reject) {
            var xhr = new XMLHttpRequest();
            xhr.overrideMimeType("application/json");
            xhr.open("GET", profilesPath, true);
            xhr.onload = function() {
                if (this.status >= 200 && this.status < 300) {
                    resolve(this.responseText);
                } else {
                    reject(this.statusText);
                }
            };
            xhr.onerror = function() {
                reject(this.statusText);
            };
            xhr.send();
        });

        fetch.then(function(body) {
            onProfilesFetch(body);
        }, function(err) {
            fail("fetch of quiet-profiles.json failed: " + err);
        });
    };

    function setMemoryInitializerPrefix(prefix) {
        memoryInitializerPrefix = prefix;
    };

    function setLibfecPrefix(prefix) {
        Module.dynamicLibraries = Module.dynamicLibraries || [];
        Module.dynamicLibraries.push(prefix + "libfec.js");
    };

    /**
     * Callback to notify user that quiet.js failed to initialize
     *
     * @callback onError
     * @memberof Quiet
     * @param {string} reason - error message related to failure
     */

    /**
     * Add a callback to be called when Quiet is ready for use, e.g. when transmitters and receivers can be created.
     * @function addReadyCallback
     * @memberof Quiet
     * @param {function} c - The user function which will be called
     * @param {onError} [onError] - User errback function
     * @example
     * addReadyCallback(function() { console.log("ready!"); });
     */
    function addReadyCallback(c, errback) {
        if (isReady()) {
            c();
            return;
        }
        readyCallbacks.push(c);
        if (errback !== undefined) {
            if (isFailed()) {
                errback(failReason);
                return;
            }
            readyErrbacks.push(errback);
        }
    };

    /**
     * Callback to notify user that quiet.js failed to initialize
     *
     * @callback onError
     * @memberof Quiet
     * @param {string} reason - error message related to failure
     */

    /**
     * Initialize Quiet and set up a callback to be called when Quiet is ready
     * @function init
     * @memberof Quiet
     * @param {object} opts - configuration options
     * @param {string} opts.profilesPrefix - path prefix to quiet-profiles.json
     *   this file configures transmitter and receiver parameters
     * @param {string} opts.memoryInitializerPrefix - path prefix to quiet-emscripten.js.mem
     * @param {string} [opts.libfecPrefix] - path prefix to libfec.js
     * @param {function} [opts.onReady] - Quiet ready callback
     * @param {onError} [opts.onError] - User errback function
     * @example
     * Quiet.init({
     *   profilesPrefix: "/",  // fetches /quiet-profiles.json
     *   memoryInitializerPrefix: "/",  // fetches /quiet-emscripten.js.mem
     *   libfecPrefix: "/",  // fetches /libfec.js
     *   onReady: function() { console.log("quiet is ready"); },
     *   onError: function(reason) { console.log("quiet failed to start: " + reason); }
     * });
     */
    function init(opts) {
        if (opts.profilesPrefix !== undefined) {
            setProfilesPrefix(opts.profilesPrefix);
        }

        if (opts.memoryInitializerPrefix !== undefined) {
            setMemoryInitializerPrefix(opts.memoryInitializerPrefix);
        }

        if (opts.libfecPrefix !== undefined) {
            setLibfecPrefix(opts.libfecPrefix);
        }

        if (opts.onReady !== undefined) {
            if (opts.onError !== undefined) {
                addReadyCallback(opts.onReady, opts.onError);
            } else {
                addReadyCallback(opts.onReady);
            }
        }
    };



    /**
     * Callback for user to provide data to a Quiet transmitter
     * @callback transmit
     * @memberof Quiet
     * @param {ArrayBuffer} payload - bytes which will be encoded and sent to speaker
     * @example
     * transmit(Quiet.str2ab("Hello, World!"));
     */

    /**
     * @typedef Transmitter
     * @type object
     * @property {transmit} transmit - queue up array buffer and begin transmitting
     * @property {function} destroy - immediately stop playback and release all resources
     * @property {Number} frameLength - length in bytes of each underlying transmit frame.
     * calls to transmit() will automatically slice passed arraybuffer into frames of
     * this length or shorter
     * @property {function} getAverageEncodeTime - returns average time in ms spent encoding data
     * into sound samples over the last 3 runs
     * @property {function} getProfile - get the profile object used to create this transmitter
     */

    /**
     * Create a new transmitter configured by the given profile name.
     * @function transmitter
     * @memberof Quiet
     * @param {object} opts - transmitter params
     * @param {string|object} opts.profile - name of profile to use, must be a key in quiet-profiles.json OR an object which contains a single profile
     * @param {function} [opts.onFinish] - user callback which will notify user when playback of all data in queue is complete
     *    if the user calls transmit multiple times before waiting for onFinish, then onFinish will be called only once after
     *    all of the data has been played out
     * @param {function} [opts.onEnqueue] - user callback which will notify user when all data passed
     *   to transmit() has been written to the transmit queue and has thus entered the transmit
     *   pipeline. for convenience, quiet.js is designed to hold as much data as you ask it to and
     *   write it to the libquiet transmit queue over time. this callback is handy because it
     *   informs the user that all data resides in libquiet, which is useful if you would like
     *   to stream data to the transmitter. this callback is the appropriate place to stream the
     *   next chunk. doing so will prevent excess memory bloat while maintaining the maximum
     *   transmit throughput. if the user calls transmit multiple times before waiting for
     *   onEnqueue, then onEnqueue will be called only once after all of the data has been
     *   played out
     * @param {boolean} [opts.buffered] - render a bounded batch of frames before playback.
     * @param {boolean} [clampFrame] - Prevent frames from overlapping sample blocks.
     *   Web Audio collects sound samples in blocks, and the browser ensures that each
     *   block plays out smoothly and atomically. However, it is possible for playback
     *   gaps to occur between these blocks due to GC pause or similar conditions.
     *   This is especially common on mobile. Enabling this flag ensures that data frames do
     *   not overlap these sample blocks so that no playback gaps will occur within a frame,
     *   which greatly degrades error performance. Setting this flag to false will increase
     *   throughput but can significantly increase error rate. Defaults to true.
     * @returns {Transmitter} - Transmitter object
     * @example
     * var tx = transmitter({profile: "robust", onFinish: function () { console.log("transmission complete"); }});
     * tx.transmit(Quiet.str2ab("Hello, World!"));
     */
    function transmitter(opts) {
        var profile = opts.profile;
        var c_profiles, c_profile;
        var profileObj;
        if (typeof profile === 'object') {
            profileObj = profile;
            c_profiles = Module.intArrayFromString(JSON.stringify({"profile": profileObj}));
            c_profile = Module.intArrayFromString("profile");
        } else {
            // get an encoder_options object for our quiet-profiles.json and profile key
            profileObj = JSON.parse(profiles)[profile];
            c_profiles = Module.intArrayFromString(profiles);
            c_profile = Module.intArrayFromString(profile);
        }

        initAudioContext();
        if (opts.buffered && profile === 'ultrasonic' && audioCtx.sampleRate < 42000) {
            throw new DOMException('Output cannot carry ultrasound', 'NotSupportedError');
        }
        var done = opts.onFinish;

        var opt = Module.ccall('quiet_encoder_profile_str', 'pointer', ['array', 'array'], [c_profiles, c_profile]);

        // libquiet internally works at 44.1kHz but the local sound card
        // may be a different rate. we inform quiet about that here
        var encoder = Module.ccall('quiet_encoder_create', 'pointer', ['pointer', 'number'], [opt, audioCtx.sampleRate]);

        Module.ccall('free', null, ['pointer'], [opt]);

        if (opts.clampFrame === undefined) {
            opts.clampFrame = true;
        }

        var frame_len;
        if (opts.clampFrame) {
            // enable close_frame which prevents data frames from overlapping multiple
            // sample buffers. this is very convenient if our system is not fast enough
            // to feed the sound card without any gaps between subsequent buffers due
            // to e.g. gc pause. inform quiet about our sample buffer size here
            frame_len = Module.ccall('quiet_encoder_clamp_frame_len', 'number', ['pointer', 'number'], [encoder, sampleBufferSize]);
        } else {
            frame_len = Module.ccall('quiet_encoder_get_frame_len', 'number', ['pointer'], [encoder]);
        }
        var samples = Module.ccall('malloc', 'pointer', ['number'], [4 * sampleBufferSize]);

        // yes, this is pointer arithmetic, in javascript :)
        var sample_view = Module.HEAPF32.subarray((samples/4), (samples/4) + sampleBufferSize);

        var dummy_osc;

        // we'll start and stop transmitter as needed
        //   if we have something to send, start it
        //   if we are done talking, stop it
        var running = false;
        var transmitter;

        // prevent races with callbacks on destroyed in-flight objects
        var destroyed = false;

        var onaudioprocess = function(e) {
            var output_l = e.outputBuffer.getChannelData(0);
            var output_r = e.outputBuffer.getChannelData(1);

            if (played === true) {
                // we've already played what's in sample_view, and it hasn't been
                //   rewritten for whatever reason, so just play out silence
                for (var i = 0; i < sampleBufferSize; i++) {
                    output_l[i] = output_r[i] = 0;
                }
                return;
            }

            played = true;

            output_l.set(sample_view);
            output_r.set(sample_view);
            window.setTimeout(writebuf, 0);
        };

        var startTransmitter = function () {
            var resume = resumeAudioContext();
            if (resume && opts.onError !== undefined) {
                resume.catch(function(error) {
                    if (!destroyed) opts.onError(error);
                });
            }
            if (destroyed) {
                return;
            }
            if (transmitter === undefined) {
                // we have to start transmitter here because mobile safari wants it to be in response to a
                // user action
                var script_processor = (audioCtx.createScriptProcessor || audioCtx.createJavaScriptNode);
                // we want a single input because some implementations will not run a node without some kind of source
                // A phone may route either output to its main speaker. Mirror both channels.
                transmitter = script_processor.call(audioCtx, sampleBufferSize, 1, 2);
                transmitter.onaudioprocess = onaudioprocess;
                // put an input node on the graph. some browsers require this to run our script processor
                // this oscillator will not actually be used in any way
                dummy_osc = audioCtx.createOscillator();
                dummy_osc.type = 'square';
                dummy_osc.frequency.value = 420;

            }
            dummy_osc.connect(transmitter);
            transmitter.connect(audioCtx.destination);
            running = true;
        };

        var stopTransmitter = function () {
            if (destroyed) {
                return;
            }
            dummy_osc.disconnect();
            transmitter.disconnect();
            running = false;
        };

        // we are only going to keep one chunk of samples around
        // ideally there will be a 1:1 sequence between writebuf and onaudioprocess
        // but just in case one gets ahead of the other, this flag will prevent us
        // from throwing away a buffer or playing a buffer twice
        var played = true;

        // payload is a list of ArrayBuffers, each one frame or smaller in length
        var payload = [];
        var payloadView = new Uint8Array(payload);

        // unfortunately, we need to flush out the browser's sound sample buffer ourselves
        // the way we do this is by writing empty blocks once we're done and *then* we can disconnect
        var empties_written = 0;

        // measure some stats about encoding time for user
        var last_emit_times = [];
        var num_emit_times = 3;

        // writebuf calls _send and _emit on the encoder
        // first we push as much payload as will fit into encoder's tx queue
        // then we create the next sample block (if played = true)
        var enqueue = function() {
            // fill as much of quiet's transmit queue as possible
            var frame_available = false;
            var frame_written = false;
            while(true) {
                var frame = payload.shift();
                if (frame === undefined) {
                    break;
                }
                frame_available = true;
                var written = Module.ccall('quiet_encoder_send', 'number', ['pointer', 'array', 'number'], [encoder, new Uint8Array(frame), frame.byteLength]);
                if (written === -1) {
                    payload.unshift(frame);
                    break;
                }
                frame_written = true;
            }

            if (payload.length === 0 && frame_written === true) {
                // we wrote at least one frame and emptied out payload, our local (js) tx queue
                // this means we have transitioned to having all data in libquiet
                // notify user about this if they like
                // this is an important transition point because it allows user to control
                // memory util without sacrificing throughput as would be the case for waiting
                // for onFinish, which is only called after everything has flushed
                if (opts.onEnqueue !== undefined) {
                    window.setTimeout(opts.onEnqueue, 0);
                }
            }

            return frame_available;
        };

        var writebuf = function() {
            if (destroyed) return;
            var frame_available = enqueue();
            if (frame_available && !running) {
                startTransmitter();
            }

            // now set the sample block
            if (played === false) {
                // the existing sample block has yet to be played
                // we are done
                return;
            }

            var before = new Date();
            var written = Module.ccall('quiet_encoder_emit', 'number', ['pointer', 'pointer', 'number'], [encoder, samples, sampleBufferSize]);
            var after = new Date();

            last_emit_times.unshift(after - before);
            if (last_emit_times.length > num_emit_times) {
                last_emit_times.pop();
            }

            // libquiet notifies us that the payload is finished by
            // returning written < number of samples we asked for
            if (frame_available === false && written === -1) {
                if (empties_written < 3) {
                    // flush out browser's sound sample buffer before quitting
                    for (var i = 0; i < sampleBufferSize; i++) {
                        sample_view[i] = 0;
                    }
                    empties_written++;
                    played = false;
                    return;
                }
                // looks like we are done
                // user callback
                if (done !== undefined) {
                        done();
                }
                if (running === true) {
                    stopTransmitter();
                }
                return;
            }

            played = false;
            empties_written = 0;

            // in this case, we are sending data, but the whole block isn't full (we're near the end)
            if (written < sampleBufferSize) {
                // be extra cautious and 0-fill what's left
                //   (we want the end of transmission to be silence, not potentially loud noise)
                for (var i = written; i < sampleBufferSize; i++) {
                    sample_view[i] = 0;
                }
            }

        };

        // A single AudioBuffer avoids timer/GC gaps inside 34-byte frames on mobile.
        // Wavecard queues the original and its replay in the same user gesture.
        var scheduled = false;
        var playback;
        function playBatch() {
            if (destroyed) return;
            scheduled = false;
            var blocks = [];
            var length = 0;
            while (true) {
                enqueue();
                var count = Module.ccall('quiet_encoder_emit', 'number',
                    ['pointer', 'pointer', 'number'], [encoder, samples, sampleBufferSize]);
                if (count <= 0) {
                    if (payload.length || !length) throw new Error('Quiet encoder stalled');
                    break;
                }
                length += count;
                if (length > audioCtx.sampleRate * 60) throw new Error('Audio batch too long');
                blocks.push(sample_view.slice(0, count));
            }
            var buffer = audioCtx.createBuffer(2, length, audioCtx.sampleRate);
            var left = buffer.getChannelData(0);
            var offset = 0;
            blocks.forEach(function(block) {
                left.set(block, offset);
                offset += block.length;
            });
            buffer.getChannelData(1).set(left);
            playback = audioCtx.createBufferSource();
            playback.buffer = buffer;
            playback.onended = function() {
                if (destroyed) return;
                playback.disconnect();
                playback = undefined;
                if (payload.length) {
                    scheduleBatch();
                } else if (done) {
                    done();
                }
            };
            playback.connect(audioCtx.destination);
            playback.start();
        }

        function scheduleBatch() {
            if (scheduled || playback) return;
            scheduled = true;
            Promise.resolve(resumeAudioContext()).then(playBatch).catch(function(error) {
                if (!destroyed && opts.onError) opts.onError(error);
            });
        }

        var transmit = function(buf) {
            if (destroyed) {
                return;
            }
            // slice up into frames and push the frames to a list
            for (var i = 0; i < buf.byteLength; ) {
                var frame = buf.slice(i, i + frame_len);
                i += frame.byteLength;
                payload.push(frame);
            }
            if (opts.buffered) scheduleBatch();
            else writebuf();
        };

        var destroy = function() {
            if (destroyed) {
                return;
            }
            Module.ccall('free', null, ['pointer'], [samples]);
            Module.ccall('quiet_encoder_destroy', null, ['pointer'], [encoder]);
            if (playback) {
                playback.onended = null;
                playback.stop();
                playback.disconnect();
                playback = undefined;
            }
            if (running === true) {
                stopTransmitter();
            }
            destroyed = true;
        };

        var getAverageEncodeTime = function() {
            if (last_emit_times.length === 0) {
                return 0;
            }
            var total = 0;
            for (var i = 0; i < last_emit_times.length; i++) {
                total += last_emit_times[i];
            }
            return total/(last_emit_times.length);
        };

        var getProfile = function() {
            return Object.assign({}, profileObj);
        };

        return {
            transmit: transmit,
            destroy: destroy,
            frameLength: frame_len,
            getAverageEncodeTime: getAverageEncodeTime,
            getProfile: getProfile
        };
    };

    /**
     * @typedef Receiver
     * @type object
     * @property {function} destroy - immediately stop sampling microphone and release all resources
     * @property {function} getAverageDecodeTime - returns average time in ms spent decoding data
     * from sound samples over the last 3 runs
     */

    /**
     * @typedef Complex
     * @type object
     * @property {Number} real - real valued component
     * @property {Number} imag - imaginary valued component
     */

    /**
     * @typedef ReceiverStats
     * @type object
     * @property [Array] symbols - received complex symbols
     * @property {Number} receivedSignalStrengthIndicator - strength of received signal, in dB
     * @property {Number} errorVectorMagnitude - magnitude of error vector between received symbols
     *   and reference symbols, in dB
     */

    /**
     * Callback used by receiver to notify user that new decoder stats were
     * generated. These stats provide instrumentation into the decoding process.
     *
     * @callback onReceiverStatsUpdate
     * @memberof Quiet
     * @param {Array} stats - Array of stats objects, one per frame detected by decoder
     */

    /**
     * Callback used by receiver to notify user that a frame was received but
     * failed checksum. Frames that fail checksum are not sent to onReceive.
     *
     * @callback onReceiveFail
     * @memberof Quiet
     * @param {number} total - total number of frames failed across lifetime of receiver
     */

    /**
     * Callback used by receiver to notify user of errors in creating receiver.
     * This is a callback because frequently this will result when the user denies
     * permission to use the mic, which happens long after the call to create
     * the receiver.
     *
     * @callback onReceiverCreateFail
     * @memberof Quiet
     * @param {string} reason - error message related to create fail
     */

    /**
     * Callback used by receiver to notify user of data received via microphone/line-in.
     *
     * @callback onReceive
     * @memberof Quiet
     * @param {ArrayBuffer} payload - chunk of data received
     */

    /**
     * Create a new receiver with the profile specified by profile (should match profile of transmitter).
     * @function receiver
     * @memberof Quiet
     * @param {object} opts - receiver params
     * @param {string|object} opts.profile - name of profile to use, must be a key in quiet-profiles.json OR an object which contains a complete profile
     * @param {onReceive} opts.onReceive - callback which receiver will call to send user received data
     * @param {function} [opts.onCreate] - called when microphone permission is granted.
     * @param {function} [opts.onInput] - called once on the first non-silent audio block.
     * @param {string[]} [opts.profiles] - profiles to decode from a single microphone.
     * @param {string} [opts.workletURL] - optional audio input worklet module.
     * @param {onReceiverCreateFail} [opts.onCreateFail] - callback to notify user that receiver could not be created
     * @param {onReceiveFail} [opts.onReceiveFail] - callback to notify user that receiver received corrupted data
     * @param {onReceiverStatsUpdate} [opts.onReceiverStatsUpdate] - callback to notify user with new decode stats
     * @returns {Receiver} - Receiver object
     * @example
     * receiver({profile: "robust", onReceive: function(payload) { console.log("received chunk of data: " + Quiet.ab2str(payload)); }});
     */
    function receiver(opts) {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            if (opts.onCreateFail) opts.onCreateFail("NotSupportedError");
            return;
        }

        initAudioContext();
        var idx = receivers_idx++;
        var destroyed = false;
        var live = false;
        var stream, source, processor;
        var decoders = [];

        function inputEnded() {
            onFailure({ name: "NotReadableError" });
        }

        function destroy() {
            if (destroyed) return;
            destroyed = true;
            if (source) source.disconnect();
            if (stream) stream.getTracks().forEach(function(track) {
                if (track.removeEventListener) track.removeEventListener("ended", inputEnded);
                track.stop();
            });
            if (processor) {
                processor.disconnect();
                if (processor.port) {
                    processor.port.onmessage = null;
                    processor.port.close();
                    processor.onprocessorerror = null;
                } else {
                    processor.onaudioprocess = null;
                }
            }
            decoders.forEach(function(decoder) { decoder.destroy(); });
            delete receivers[idx];
        }

        function onFailure(reason) {
            if (destroyed) return;
            destroy();
            if (opts.onCreateFail) opts.onCreateFail(reason.name || "AudioInputError");
        }

        function consume(input) {
            if (destroyed) return;
            if (!live && input.some(function(value) { return Math.abs(value) > 1e-7; })) {
                live = true;
                if (opts.onInput) opts.onInput();
            }
            decoders.forEach(function(decoder) { decoder.consume(input); });
        }

        async function connect(input) {
            if (destroyed) {
                input.getTracks().forEach(function(track) { track.stop(); });
                return;
            }
            stream = input;
            stream.getTracks().forEach(function(track) {
                if (track.addEventListener) track.addEventListener("ended", inputEnded);
            });
            if (opts.onCreate) opts.onCreate();

            // The permission sheet can interrupt Web Audio or change its sample rate.
            // Resume again before building the decoders for the active route.
            await resumeAudioContext();
            if (destroyed) return;
            source = audioCtx.createMediaStreamSource(stream);
            if (opts.workletURL && audioCtx.audioWorklet && window.AudioWorkletNode) {
                try {
                    await loadInputWorklet(opts.workletURL);
                    if (destroyed) return;
                    processor = new window.AudioWorkletNode(audioCtx, 'wavecard-input', {
                        channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1]
                    });
                    processor.port.onmessage = function(event) { consume(event.data); };
                    processor.onprocessorerror = inputEnded;
                } catch (error) {
                    if (destroyed) return;
                    // Older WebKit versions can expose audioWorklet but reject the module.
                }
            }
            if (!processor) {
                processor = audioCtx.createScriptProcessor(sampleBufferSize, 1, 1);
                processor.onaudioprocess = function(event) {
                    consume(event.inputBuffer.getChannelData(0));
                };
            }
            // One microphone feeds independent decoders. Neither writes to its output.
            var modes = opts.profiles || [opts.profile];
            modes.forEach(function(profile) {
                if (profile !== 'ultrasonic' || audioCtx.sampleRate >= 42000) {
                    decoders.push(createDecoder(profile, opts));
                }
            });
            if (!decoders.length) throw new DOMException('Unsupported sample rate', 'NotSupportedError');
            source.connect(processor);
            processor.connect(audioCtx.destination);
        }

        receivers[idx] = destroy;
        try {
            var resume = resumeAudioContext();
            if (resume) resume.catch(onFailure);
            navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
            }).then(connect, onFailure).catch(onFailure);
        } catch (reason) {
            onFailure(reason);
        }
        return {
            destroy: destroy,
            getAverageDecodeTime: function() {
                return decoders.reduce(function(sum, decoder) { return sum + decoder.getAverageDecodeTime(); }, 0);
            }
        };
    }

    var workletContext;
    var workletReady;
    function loadInputWorklet(url) {
        if (audioCtx !== workletContext || !workletReady) {
            workletContext = audioCtx;
            workletReady = audioCtx.audioWorklet.addModule(url).catch(function(error) {
                workletReady = undefined;
                throw error;
            });
        }
        return workletReady;
    }

    function createDecoder(profile, opts) {
        var c_profiles, c_profile;
        if (typeof profile === 'object') {
            c_profiles = Module.intArrayFromString(JSON.stringify({"profile": profile}));
            c_profile = Module.intArrayFromString("profile");
        } else {
            c_profiles = Module.intArrayFromString(profiles);
            c_profile = Module.intArrayFromString(profile);
        }
        var opt = Module.ccall('quiet_decoder_profile_str', 'pointer', ['array', 'array'], [c_profiles, c_profile]);

        // inform quiet about our local sound card's sample rate so that it can resample to its internal sample rate
        var decoder = Module.ccall('quiet_decoder_create', 'pointer', ['pointer', 'number'], [opt, audioCtx.sampleRate]);

        Module.ccall('free', null, ['pointer'], [opt]);

        var samples = Module.ccall('malloc', 'pointer', ['number'], [4 * sampleBufferSize]);

        var frame = Module.ccall('malloc', 'pointer', ['number'], [frameBufferSize]);

        if (opts.onReceiverStatsUpdate !== undefined) {
            Module.ccall('quiet_decoder_enable_stats', null, ['pointer'], [decoder]);
        }

        var destroyed = false;

        var readbuf = function() {
            if (destroyed) {
                return;
            }
            while (!destroyed) {
                var read = Module.ccall('quiet_decoder_recv', 'number', ['pointer', 'pointer', 'number'], [decoder, frame, frameBufferSize]);
                if (read === -1) {
                    break;
                }
                // convert from emscripten bytes to js string. more pointer arithmetic.
                var frameArray = Module.HEAP8.slice(frame, frame + read);
                opts.onReceive(frameArray.buffer);
            }
        };

        var lastChecksumFailCount = 0;
        var last_consume_times = [];
        var num_consume_times = 3;
        var consume = function(input) {
            if (destroyed) {
                return;
            }
            // Consume before the next callback can overwrite this shared PCM buffer.
            Module.HEAPF32.set(input, samples / 4);
            var before = new Date();
            Module.ccall('quiet_decoder_consume', 'number', ['pointer', 'pointer', 'number'], [decoder, samples, input.length]);
            var after = new Date();

            last_consume_times.unshift(after - before);
            if (last_consume_times.length > num_consume_times) {
                last_consume_times.pop();
            }



            var currentChecksumFailCount = Module.ccall('quiet_decoder_checksum_fails', 'number', ['pointer'], [decoder]);
            if ((opts.onReceiveFail !== undefined) && (currentChecksumFailCount > lastChecksumFailCount)) {
                window.setTimeout(function() { if (!destroyed) opts.onReceiveFail(currentChecksumFailCount); }, 0);
            }
            lastChecksumFailCount = currentChecksumFailCount;

            if (opts.onReceiverStatsUpdate !== undefined) {
                var num_frames_ptr = Module.ccall('malloc', 'pointer', ['number'], [4]);
                var frames = Module.ccall('quiet_decoder_consume_stats', 'pointer', ['pointer', 'pointer'], [decoder, num_frames_ptr]);
                // time for some more pointer arithmetic
                var num_frames = Module.HEAPU32[num_frames_ptr/4];
                Module.ccall('free', null, ['pointer'], [num_frames_ptr]);

                var framesize = 4 + 4 + 4 + 4 + 4;
                var stats = [];

                for (var i = 0; i < num_frames; i++) {
                    var frameStats = {};
                    var frame = (frames + i*framesize)/4;
                    var symbols = Module.HEAPU32[frame];
                    var num_symbols = Module.HEAPU32[frame + 1];
                    frameStats.errorVectorMagnitude = Module.HEAPF32[frame + 2];
                    frameStats.receivedSignalStrengthIndicator = Module.HEAPF32[frame + 3];

                    frameStats.symbols = [];
                    for (var j = 0; j < num_symbols; j++) {
                        var symbol = (symbols + 8*j)/4;
                        frameStats.symbols.push({
                            real: Module.HEAPF32[symbol],
                            imag: Module.HEAPF32[symbol + 1]
                        });
                    }
                    stats.push(frameStats);
                }
                opts.onReceiverStatsUpdate(stats);
            }
            readbuf();
        };
        var getAverageDecodeTime = function() {
            if (last_consume_times.length === 0) {
                return 0;
            }
            var total = 0;
            for (var i = 0; i < last_consume_times.length; i++) {
                total += last_consume_times[i];
            }
            return total/(last_consume_times.length);
        };

        return {
            destroy: function() {
                if (destroyed) return;
                destroyed = true;
                Module.ccall('free', null, ['pointer'], [samples]);
                Module.ccall('free', null, ['pointer'], [frame]);
                Module.ccall('quiet_decoder_destroy', null, ['pointer'], [decoder]);
            },
            consume: consume,
            getAverageDecodeTime: getAverageDecodeTime
        };
    };

    /**
     * Convert a string to array buffer in UTF8
     * @function str2ab
     * @memberof Quiet
     * @param {string} s - string to be converted
     * @returns {ArrayBuffer} buf - converted arraybuffer
     */
    function str2ab(s) {
        var s_utf8 = unescape(encodeURIComponent(s));
        var buf = new ArrayBuffer(s_utf8.length);
        var bufView = new Uint8Array(buf);
        for (var i = 0; i < s_utf8.length; i++) {
            bufView[i] = s_utf8.charCodeAt(i);
        }
        return buf;
    };

    /**
     * Convert an array buffer in UTF8 to string
     * @function ab2str
     * @memberof Quiet
     * @param {ArrayBuffer} ab - array buffer to be converted
     * @returns {string} s - converted string
     */
    function ab2str(ab) {
        return decodeURIComponent(escape(String.fromCharCode.apply(null, new Uint8Array(ab))));
    };

    /**
     * Merge 2 ArrayBuffers
     * This is a convenience function to assist user receiver functions that
     * want to aggregate multiple payloads.
     * @function mergeab
     * @memberof Quiet
     * @param {ArrayBuffer} ab1 - beginning ArrayBuffer
     * @param {ArrayBuffer} ab2 - ending ArrayBuffer
     * @returns {ArrayBuffer} buf - ab1 merged with ab2
     */
    function mergeab(ab1, ab2) {
        var tmp = new Uint8Array(ab1.byteLength + ab2.byteLength);
        tmp.set(new Uint8Array(ab1), 0);
        tmp.set(new Uint8Array(ab2), ab1.byteLength);
        return tmp.buffer;
    };

    // End every active receiver and release any streams that arrive later.
    function disconnect() {
        Object.keys(receivers).forEach(function(idx) { receivers[idx](); });
    }

    return {
        emscriptenInitialized: onEmscriptenInitialized,
        emscriptenLocateFile: onEmscriptenLocateFile,
        addReadyCallback: addReadyCallback,
        init: init,
        transmitter: transmitter,
        receiver: receiver,
        str2ab: str2ab,
        ab2str: ab2str,
        mergeab: mergeab,
        disconnect: disconnect
    };
})();

// extend emscripten Module
var Module = {
    onRuntimeInitialized: Quiet.emscriptenInitialized,
    locateFile: Quiet.emscriptenLocateFile
};
