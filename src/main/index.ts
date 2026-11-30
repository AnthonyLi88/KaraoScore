import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import ytDlp from 'yt-dlp-exec'
import ffmpegStatic from 'ffmpeg-static'
import { registerTestAssetIpc } from './testAssets'

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.karaoscore')

  // Register Test Assets IPC Handlers
  registerTestAssetIpc()

  // Audio Downloader IPC
  ipcMain.handle('download-audio', async (_, url: string, type: string = 'track') => {
    try {
      // Unify the output filename so vocal isolation can always find it regardless of source
      const fs = require('fs');
      const userDataDir = app.getPath('userData');
      const outputPath = join(userDataDir, `track_${type}.mp3`);
      const outputTemplate = join(userDataDir, `track_${type}.%(ext)s`);
      await fs.promises.rm(outputPath, { force: true });
      console.log(`Downloading ${type} audio from ${url}...`);

      await ytDlp(url, {
        extractAudio: true,
        audioFormat: 'mp3',
        output: outputTemplate,
        ffmpegLocation: ffmpegStatic || undefined,
        noCheckCertificate: true,
        noWarnings: true,
        preferFreeFormats: true,
        noPlaylist: true
      });

      console.log('Download complete! Reading file to base64...');

      const buffer = await fs.promises.readFile(outputPath);
      const base64Audio = buffer.toString('base64');
      const dataUri = `data:audio/mp3;base64,${base64Audio}`;

      return { success: true, audioUrl: dataUri };
    } catch (error: any) {
      console.error('Download error:', error);
      return { success: false, error: error.message };
    }
  })

  // Audio Normalizer IPC (for local files)
  ipcMain.handle('normalize-audio', async (_, inputPath: string, type: string = 'track') => {
    try {
      const outputPath = join(app.getPath('userData'), `track_${type}.mp3`);
      console.log(`Normalizing local audio from ${inputPath}...`);
      
      const { spawn } = require('child_process');
      await new Promise<void>((resolve, reject) => {
        // -y overwrites, -i is input. We must remove loudnorm so phase isn't destroyed.
        const proc = spawn(ffmpegStatic, ['-y', '-i', inputPath, outputPath]);
        
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`ffmpeg exited with code ${code}`));
        });
      });

      console.log('Normalization complete! Reading file to base64...');
      
      const fs = require('fs');
      const buffer = await fs.promises.readFile(outputPath);
      const base64Audio = buffer.toString('base64');
      const dataUri = `data:audio/mp3;base64,${base64Audio}`;

      return { success: true, audioUrl: dataUri };
    } catch (error: any) {
      console.error('Normalize error:', error);
      return { success: false, error: error.message };
    }
  })

  // User Mic Recording IPC
  ipcMain.handle('save-recording', async (_, buffer: Uint8Array) => {
    try {
      const fs = require('fs');
      const rawPath = join(app.getPath('userData'), 'track_recording_raw.webm');
      const outputPath = join(app.getPath('userData'), 'track_recording.mp3');

      console.log(`Saving ${buffer.length} bytes of user recording...`);
      await fs.promises.writeFile(rawPath, Buffer.from(buffer));

      // Convert to mp3 using ffmpeg
      const { spawn } = require('child_process');
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(ffmpegStatic, ['-y', '-i', rawPath, outputPath]);
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`ffmpeg conversion failed with code ${code}`));
        });
      });

      console.log('Recording converted to mp3! Reading to base64...');
      const convertedBuffer = await fs.promises.readFile(outputPath);
      const base64Audio = convertedBuffer.toString('base64');
      const dataUri = `data:audio/mp3;base64,${base64Audio}`;

      return { success: true, audioUrl: dataUri };
    } catch (error: any) {
      console.error('Save recording error:', error);
      return { success: false, error: error.message };
    }
  })

  // Vocal Isolation IPC (Phase Cancellation)
  ipcMain.handle('isolate-vocals-phase', async () => {
    try {
      const normalPath = join(app.getPath('userData'), `track_normal.mp3`);
      const instrumentalPath = join(app.getPath('userData'), `track_instrumental.mp3`);
      const outputPath = join(app.getPath('userData'), `track_vocals_phase.mp3`);
      
      console.log(`Isolating vocals via phase cancellation...`);
      
      const { spawn } = require('child_process');
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(ffmpegStatic, [
          '-y', 
          '-i', normalPath, 
          '-i', instrumentalPath, 
          '-filter_complex', '[0:a][1:a]amerge=inputs=2[a];[a]pan=stereo|c0=c0-c2|c1=c1-c3[out]', 
          '-map', '[out]', 
          outputPath
        ]);
        
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`ffmpeg exited with code ${code}. Ensure both tracks are downloaded.`));
        });
      });

      console.log('Phase Isolation complete! Reading file to base64...');
      const fs = require('fs');
      const buffer = await fs.promises.readFile(outputPath);
      const base64Audio = buffer.toString('base64');
      const dataUri = `data:audio/mp3;base64,${base64Audio}`;

      return { success: true, audioUrl: dataUri };
    } catch (error: any) {
      console.error('Phase Isolate error:', error);
      return { success: false, error: error.message };
    }
  })

  // AI Environment Check IPC
  ipcMain.handle('check-demucs-env', async () => {
    try {
      const { execSync } = require('child_process');
      const isWindows = process.platform === 'win32';
      const pythonCmd = isWindows ? 'python' : 'python3';
      
      // 1. Check if Python is installed
      try {
        execSync(`${pythonCmd} --version`);
      } catch (e) {
        return { status: 'missing_python', message: 'Python 3 is not installed or not in PATH.' };
      }

      // 2. Check if venv exists and demucs is installed
      const venvDir = join(app.getPath('userData'), 'ai-env');
      const demucsCmd = join(venvDir, isWindows ? 'Scripts' : 'bin', isWindows ? 'demucs.exe' : 'demucs');
      
      const fs = require('fs');
      if (fs.existsSync(demucsCmd)) {
        return { status: 'ready' };
      } else {
        return { status: 'needs_install' };
      }
    } catch (e: any) {
      return { status: 'error', message: e.message };
    }
  });

  // AI Installation IPC
  ipcMain.handle('install-demucs', async () => {
    try {
      const { spawn } = require('child_process');
      const isWindows = process.platform === 'win32';
      const pythonCmd = isWindows ? 'python' : 'python3';
      const venvDir = join(app.getPath('userData'), 'ai-env');
      const pipCmd = join(venvDir, isWindows ? 'Scripts' : 'bin', isWindows ? 'pip.exe' : 'pip');

      console.log('Creating Python virtual environment...');
      
      await new Promise<void>((resolve, reject) => {
        // Standard venv creation
        const proc = spawn(pythonCmd, ['-m', 'venv', venvDir]);
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error('Failed to create virtual environment.'));
        });
      });

      console.log('Installing demucs into virtual environment...');

      await new Promise<void>((resolve, reject) => {
        // Demucs relies on numpy and torchaudio but sometimes pip doesn't fetch them properly
        const proc = spawn(pipCmd, ['install', '-U', 'demucs', 'torchaudio', 'numpy']);
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error('Failed to install demucs via pip.'));
        });
      });

      return { success: true };
    } catch (e: any) {
      console.error('Install error:', e);
      return { success: false, error: e.message };
    }
  });

  // Vocal Isolation IPC (AI Demucs)
  ipcMain.handle('isolate-vocals-demucs', async (_, trackType: string = 'normal') => {
    try {
      const inputPath = join(app.getPath('userData'), `track_${trackType}.mp3`);
      const outputDir = join(app.getPath('userData'), 'demucs_output');
      
      const isWindows = process.platform === 'win32';
      const venvDir = join(app.getPath('userData'), 'ai-env');
      const demucsCmd = join(venvDir, isWindows ? 'Scripts' : 'bin', isWindows ? 'demucs.exe' : 'demucs');
      
      console.log(`Isolating vocals via Demucs AI from track_${trackType}.mp3...`);
      
      const { spawn } = require('child_process');
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(demucsCmd, ['--two-stems', 'vocals', '-n', 'htdemucs', '-o', outputDir, inputPath]);
        
        let errorOutput = '';
        proc.stderr.on('data', (data: any) => {
          errorOutput += data.toString();
        });
        
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`Demucs failed (code ${code}): ${errorOutput}`));
        });
      });

      console.log('AI Isolation complete! Reading file to base64...');
      const fs = require('fs');
      // Demucs outputs to: outputDir / htdemucs / <file_stem> / vocals.wav & no_vocals.wav
      const trackStem = `track_${trackType}`;
      const vocalsPath = join(outputDir, 'htdemucs', trackStem, 'vocals.wav');
      const noVocalsPath = join(outputDir, 'htdemucs', trackStem, 'no_vocals.wav');
      
      const buffer = await fs.promises.readFile(vocalsPath);
      const base64Audio = buffer.toString('base64');
      const dataUri = `data:audio/wav;base64,${base64Audio}`;

      let instrumentalUri: string | undefined = undefined;
      if (fs.existsSync(noVocalsPath)) {
        // Also save/convert to track_instrumental.mp3 for consistency across playback and recording
        const instrumentalMp3 = join(app.getPath('userData'), 'track_instrumental.mp3');
        await new Promise<void>((resolveConvert) => {
          const cvt = spawn(ffmpegStatic, ['-y', '-i', noVocalsPath, instrumentalMp3]);
          cvt.on('close', () => resolveConvert());
        });

        const noVocalsBuffer = await fs.promises.readFile(noVocalsPath);
        instrumentalUri = `data:audio/wav;base64,${noVocalsBuffer.toString('base64')}`;
      }

      return { success: true, audioUrl: dataUri, instrumentalUrl: instrumentalUri };
    } catch (error: any) {
      console.error('Demucs error:', error);
      return { success: false, error: error.message };
    }
  })

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
