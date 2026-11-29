#!/usr/bin/env python3
"""Reference boundary checks only; no model imports or speech generation."""
import hashlib
import importlib.util
from pathlib import Path
import unittest

ROOT=Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location('existing_speech',ROOT/'scripts/preview-speech.py')
speech=importlib.util.module_from_spec(spec)
spec.loader.exec_module(speech)

class ReferenceValidation(unittest.TestCase):
    def request(self):
        return {'text':'A technical validation sentence.','language':'en-US','profile':'female','output':str(ROOT/'.cache/preview-speech/audio/reference-validation.wav')}

    def test_default_reference_is_unchanged(self):
        value=speech.validate(self.request())
        self.assertIsNone(value['reference'])
        self.assertEqual(value['seed'],42)

    def test_exact_local_reference_is_accepted(self):
        file=ROOT/'.cache/preview-speech/references/p225_003_mic1.flac'
        sha=hashlib.sha256(file.read_bytes()).hexdigest()
        value=speech.validate({**self.request(),'reference':{'path':str(file),'sha256':sha,'id':'reference-validation'}})
        self.assertEqual(value['reference']['sha256'],sha)

    def test_changed_reference_is_rejected(self):
        file=ROOT/'.cache/preview-speech/references/p225_003_mic1.flac'
        with self.assertRaises(ValueError):
            speech.validate({**self.request(),'reference':{'path':str(file),'sha256':'0'*64,'id':'reference-validation'}})

    def test_outside_reference_is_rejected(self):
        file=ROOT/'scripts/preview-speech.py'
        with self.assertRaises(ValueError):
            speech.validate({**self.request(),'reference':{'path':str(file),'sha256':hashlib.sha256(file.read_bytes()).hexdigest(),'id':'reference-validation'}})

if __name__=='__main__': unittest.main()
